import { randomUUID } from 'node:crypto'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { computeAffectionLevel } from '../shared/pet'
import { computeRollingRepeatSpawns, getNextRepeatWorkDate } from '../shared/scheduler'
import {
  buildTombstoneMap,
  collectReferencedAttachments,
  dedupeRepeatOpenTasks,
  isSyncAllowedSettingKey,
  type SyncBundle,
  type SyncEntityType,
  type SyncSettingEntry,
  type SyncTombstone
} from '../shared/sync'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeMode,
  NoteItem,
  NoteStatus,
  PetProfile,
  PosterKey,
  ReminderStateRow,
  TaskDateSummary,
  TaskItem,
  TaskKind,
  TaskRepeatRule,
  TaskStatus,
  UpdateTaskInput
} from '../shared/types'

export type UpsertAnimeInput = {
  id?: string
  bgmSubjectId: number
  title: string
  posterKey?: PosterKey
  posterUrl?: string | null
  mode?: AnimeMode
  updateMode?: boolean
  collectionStatus?: AnimeCollectionStatus
  updateStatus?: boolean
  airDate?: string
  weekday: number
  airTime?: string
  updateScheduleIfDefault?: boolean
  subOffsetMin?: number
  currentEp?: number
  watchedEp?: number
  totalEp?: number
  score?: number | null
  rank?: number | null
  userRate?: number | null
}

type SqlRow = Record<string, SQLOutputValue>

export type CreateTaskInput = {
  title: string
  kind: TaskKind
  workDate: string
  startTime?: string | null
  endTime?: string | null
  repeatRule?: TaskRepeatRule
  urgent?: boolean
  imagePath?: string | null
  sourceNoteId?: string | null
}

export type CreateNoteInput = {
  content: string
  url?: string | null
  imagePath?: string | null
  createdAt?: number
}

function asStr(v: SQLOutputValue): string {
  return typeof v === 'string' ? v : String(v ?? '')
}

function asNullableStr(v: SQLOutputValue): string | null {
  return v === null || v === undefined ? null : String(v)
}

function asNum(v: SQLOutputValue): number {
  return typeof v === 'number' ? v : Number(v ?? 0)
}

function asNullableNum(v: SQLOutputValue): number | null {
  return v === null || v === undefined ? null : Number(v)
}

function mapTaskRow(row: SqlRow): TaskItem {
  return {
    id: asStr(row['id']),
    title: asStr(row['title']),
    kind: asStr(row['kind']) as TaskKind,
    workDate: asStr(row['work_date']),
    startTime: asNullableStr(row['start_time']),
    endTime: asNullableStr(row['end_time']),
    repeatRule: asStr(row['repeat_rule']) as TaskRepeatRule,
    urgent: asNum(row['urgent']) === 1,
    imagePath: asNullableStr(row['image_path']),
    status: asStr(row['status']) as TaskStatus,
    sourceNoteId: asNullableStr(row['source_note_id']),
    createdAt: asNum(row['created_at']),
    updatedAt: asNum(row['updated_at']),
    completedAt: asNullableNum(row['completed_at'])
  }
}

function mapNoteRow(row: SqlRow): NoteItem {
  return {
    id: asStr(row['id']),
    content: asStr(row['content']),
    url: asNullableStr(row['url']),
    imagePath: asNullableStr(row['image_path']),
    status: asStr(row['status']) as NoteStatus,
    archivedMdPath: asNullableStr(row['archived_md_path']),
    promotedTaskId: asNullableStr(row['promoted_task_id']),
    createdAt: asNum(row['created_at']),
    updatedAt: asNum(row['updated_at'])
  }
}

function mapAnimeRow(row: SqlRow): AnimeItem {
  const rawMode = asStr(row['mode'])
  const rawStatus = asStr(row['collection_status'])
  const collectionStatus: AnimeCollectionStatus =
    rawStatus === 'wish' || rawStatus === 'on_hold' || rawStatus === 'completed'
      ? rawStatus
      : 'watching'
  return {
    id: asStr(row['id']),
    bgmSubjectId: asNullableNum(row['bgm_subject_id']),
    title: asStr(row['title']),
    posterKey: asStr(row['poster_key']) as PosterKey,
    posterUrl: asNullableStr(row['poster_url']),
    mode: rawMode === 'backlog' ? 'backlog' : 'airing',
    collectionStatus,
    airDate: asStr(row['air_date']),
    weekday: asNum(row['weekday']),
    airTime: asStr(row['air_time']),
    subOffsetMin: asNum(row['sub_offset_min']),
    currentEp: asNum(row['current_ep']),
    watchedEp: asNum(row['watched_ep']),
    totalEp: asNum(row['total_ep']),
    score: asNullableNum(row['score']),
    rank: asNullableNum(row['rank']),
    userRate: asNullableNum(row['user_rate']),
    pinned: asNum(row['pinned']) === 1,
    updatedAt: asNum(row['updated_at'])
  }
}

/**
 * ReminNote v2 极简 SQLite 仓库（5 张表：tasks / notes / anime_subscriptions / reminder_state / settings）。
 * 直接复用 Node 24 / Electron 38 内置 node:sqlite，零原生编译依赖。
 */
export class ReminNoteDb {
  readonly db: DatabaseSync
  private tasksRevision = 0

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec('PRAGMA busy_timeout = 5000;')
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.migrate()
  }

  getTasksRevision(): number {
    return this.tasksRevision
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'anytime',
        work_date TEXT NOT NULL,
        start_time TEXT,
        end_time TEXT,
        repeat_rule TEXT NOT NULL DEFAULT 'none',
        urgent INTEGER NOT NULL DEFAULT 0,
        image_path TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        source_note_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_work_date_status
        ON tasks(work_date, status);

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        url TEXT,
        image_path TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        archived_md_path TEXT,
        promoted_task_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notes_status_created
        ON notes(status, created_at);

      CREATE TABLE IF NOT EXISTS anime_subscriptions (
        id TEXT PRIMARY KEY,
        bgm_subject_id INTEGER,
        title TEXT NOT NULL,
        poster_key TEXT NOT NULL DEFAULT 'frieren',
        poster_url TEXT,
        mode TEXT NOT NULL DEFAULT 'airing',
        collection_status TEXT NOT NULL DEFAULT 'watching',
        air_date TEXT NOT NULL DEFAULT '',
        weekday INTEGER NOT NULL DEFAULT 5,
        air_time TEXT NOT NULL DEFAULT '23:00',
        sub_offset_min INTEGER NOT NULL DEFAULT 60,
        current_ep INTEGER NOT NULL DEFAULT 1,
        watched_ep INTEGER NOT NULL DEFAULT 0,
        total_ep INTEGER NOT NULL DEFAULT 12,
        score REAL,
        rank INTEGER,
        user_rate INTEGER,
        pinned INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminder_state (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        snoozed_until INTEGER,
        last_fired_at INTEGER,
        fire_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (entity_type, entity_id)
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pet_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        snacks INTEGER NOT NULL DEFAULT 3,
        total_fed INTEGER NOT NULL DEFAULT 0,
        total_pets INTEGER NOT NULL DEFAULT 0,
        affection_xp INTEGER NOT NULL DEFAULT 0,
        companion_days INTEGER NOT NULL DEFAULT 1,
        last_active_work_date TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_tombstones (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        PRIMARY KEY (entity_type, entity_id)
      );
    `)

    // 无损兼容旧版数据库：补齐 tasks 与 anime_subscriptions 增量列
    const taskCols = this.db.prepare('PRAGMA table_info(tasks)').all() as SqlRow[]
    const taskColNames = new Set(taskCols.map((c) => asStr(c['name'])))
    if (!taskColNames.has('urgent')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0;')
    }
    if (!taskColNames.has('image_path')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN image_path TEXT;')
    }

    const cols = this.db.prepare('PRAGMA table_info(anime_subscriptions)').all() as SqlRow[]
    const colNames = new Set(cols.map((c) => asStr(c['name'])))
    if (!colNames.has('mode')) {
      this.db.exec("ALTER TABLE anime_subscriptions ADD COLUMN mode TEXT NOT NULL DEFAULT 'airing';")
    }
    if (!colNames.has('collection_status')) {
      this.db.exec(
        "ALTER TABLE anime_subscriptions ADD COLUMN collection_status TEXT NOT NULL DEFAULT 'watching';"
      )
    }
    if (!colNames.has('air_date')) {
      this.db.exec("ALTER TABLE anime_subscriptions ADD COLUMN air_date TEXT NOT NULL DEFAULT '';")
    }
    if (!colNames.has('pinned')) {
      this.db.exec('ALTER TABLE anime_subscriptions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;')
    }
    if (!colNames.has('score')) {
      this.db.exec('ALTER TABLE anime_subscriptions ADD COLUMN score REAL;')
    }
    if (!colNames.has('rank')) {
      this.db.exec('ALTER TABLE anime_subscriptions ADD COLUMN rank INTEGER;')
    }
    if (!colNames.has('user_rate')) {
      this.db.exec('ALTER TABLE anime_subscriptions ADD COLUMN user_rate INTEGER;')
    }
    this.db.exec(
      "UPDATE anime_subscriptions SET poster_url = REPLACE(poster_url, 'http://', 'https://') WHERE poster_url LIKE 'http://%';"
    )
  }

  seedIfFirstRun(todayWorkDate: string, kazumiPath: string, now: number = Date.now()): void {
    const flag = this.db.prepare('SELECT value FROM settings WHERE key = ?').get('initialized') as
      | SqlRow
      | undefined
    if (flag && flag['value'] === '1') return

    const defaults: Record<string, string> = {
      skin: 'acrylic',
      material: 'acrylic',
      opacity: '44',
      muted: '0',
      dayBoundaryHour: '4',
      quietEnabled: '0',
      quietStart: '23:30',
      quietEnd: '08:00',
      bangumiUsername: '',
      bangumiToken: '',
      bangumiSyncTypes: 'watching,wish,on_hold,completed',
      kazumiPath,
      initialized: '1'
    }
    for (const [key, value] of Object.entries(defaults)) {
      this.setSetting(key, value, now)
    }
    // 保留空库干净启动，不注入硬编码演示番剧/任务/闪念
    void todayWorkDate
  }

  getSettings(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as SqlRow[]
    const out: Record<string, string> = {}
    for (const row of rows) {
      out[asStr(row['key'])] = asStr(row['value'])
    }
    return out
  }

  setSetting(key: string, value: string, now: number = Date.now()): void {
    this.db
      .prepare(`
        INSERT INTO settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(key, value, now)
  }

  listTasksByBuckets(todayWorkDate: string): {
    overdueTasks: TaskItem[]
    todayTasks: TaskItem[]
    upcomingTasks: TaskItem[]
  } {
    const overdueRows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status = 'open' AND work_date < ?
        ORDER BY work_date ASC, CASE kind WHEN 'anytime' THEN 1 ELSE 0 END, COALESCE(start_time, '99:99') ASC, created_at ASC
      `)
      .all(todayWorkDate) as SqlRow[]

    const todayRows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status IN ('open', 'done') AND work_date = ?
        ORDER BY
          CASE status WHEN 'open' THEN 0 ELSE 1 END,
          CASE kind WHEN 'anytime' THEN 1 ELSE 0 END,
          COALESCE(start_time, '99:99') ASC,
          created_at ASC
      `)
      .all(todayWorkDate) as SqlRow[]

    const upcomingRows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status = 'open' AND work_date > ?
        ORDER BY work_date ASC, CASE kind WHEN 'anytime' THEN 1 ELSE 0 END, COALESCE(start_time, '99:99') ASC, created_at ASC
      `)
      .all(todayWorkDate) as SqlRow[]

    return {
      overdueTasks: overdueRows.map(mapTaskRow),
      todayTasks: todayRows.map(mapTaskRow),
      upcomingTasks: upcomingRows.map(mapTaskRow)
    }
  }

  listTasksForDate(workDate: string): TaskItem[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status IN ('open', 'done') AND work_date = ?
        ORDER BY
          CASE status WHEN 'open' THEN 0 ELSE 1 END,
          CASE kind WHEN 'anytime' THEN 1 ELSE 0 END,
          COALESCE(start_time, '99:99') ASC,
          created_at ASC
      `)
      .all(workDate) as SqlRow[]
    return rows.map(mapTaskRow)
  }

  listTaskDateCounts(): Record<string, TaskDateSummary> {
    const rows = this.db
      .prepare(`
        SELECT
          work_date,
          SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_count,
          SUM(CASE WHEN status = 'open' AND repeat_rule = 'none' THEN 1 ELSE 0 END) AS one_off_open_count,
          SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done_count
        FROM tasks
        WHERE status IN ('open', 'done')
        GROUP BY work_date
        ORDER BY work_date ASC
      `)
      .all() as SqlRow[]
    const out: Record<string, TaskDateSummary> = {}
    for (const row of rows) {
      out[asStr(row['work_date'])] = {
        open: asNum(row['open_count']),
        done: asNum(row['done_count']),
        oneOffOpen: asNum(row['one_off_open_count'])
      }
    }
    return out
  }

  getTaskById(id: string): TaskItem | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as SqlRow | undefined
    return row ? mapTaskRow(row) : null
  }

  createTask(input: CreateTaskInput, now: number = Date.now()): TaskItem {
    const id = `t-${randomUUID()}`
    this.db
      .prepare(`
        INSERT INTO tasks
          (id, title, kind, work_date, start_time, end_time, repeat_rule, urgent, image_path, status, source_note_id, created_at, updated_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, NULL)
      `)
      .run(
        id,
        input.title,
        input.kind,
        input.workDate,
        input.startTime ?? null,
        input.endTime ?? null,
        input.repeatRule ?? 'none',
        input.urgent ? 1 : 0,
        input.imagePath ?? null,
        input.sourceNoteId ?? null,
        now,
        now
      )
    this.tasksRevision += 1
    return this.getTaskById(id)!
  }

  toggleTask(
    id: string,
    now: number = Date.now()
  ): { task: TaskItem; spawnedTask: TaskItem | null } | null {
    const existing = this.getTaskById(id)
    if (!existing) return null
    const nextStatus: TaskStatus = existing.status === 'done' ? 'open' : 'done'
    const completedAt = nextStatus === 'done' ? now : null
    this.db
      .prepare('UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, completedAt, now, id)
    this.tasksRevision += 1

    let spawnedTask: TaskItem | null = null
    if (nextStatus === 'done') {
      this.clearReminderState('task', id)
      const nextDate = getNextRepeatWorkDate(existing.workDate, existing.repeatRule)
      if (nextDate) {
        const dup = this.db
          .prepare(`
            SELECT id FROM tasks
            WHERE status = 'open'
              AND work_date = ?
              AND title = ?
              AND COALESCE(start_time, '') = COALESCE(?, '')
              AND repeat_rule = ?
            LIMIT 1
          `)
          .get(nextDate, existing.title, existing.startTime, existing.repeatRule) as SqlRow | undefined
        if (!dup) {
          spawnedTask = this.createTask(
            {
              title: existing.title,
              kind: existing.kind,
              workDate: nextDate,
              startTime: existing.startTime,
              endTime: existing.endTime,
              repeatRule: existing.repeatRule,
              urgent: existing.urgent,
              imagePath: existing.imagePath
            },
            now
          )
        }
      }
    }

    return { task: this.getTaskById(id)!, spawnedTask }
  }

  ensureRollingRepeatTasks(
    todayWorkDate: string,
    rollingDays = 7,
    now: number = Date.now()
  ): TaskItem[] {
    const rows = this.db
      .prepare("SELECT * FROM tasks WHERE repeat_rule != 'none' AND status != 'dismissed'")
      .all() as SqlRow[]
    const repeatTasks = rows.map(mapTaskRow)
    const spawns = computeRollingRepeatSpawns(repeatTasks, todayWorkDate, rollingDays)
    if (spawns.length === 0) return []
    return spawns.map((s) => this.createTask(s, now))
  }

  toggleTaskUrgent(id: string, now: number = Date.now()): TaskItem | null {
    const existing = this.getTaskById(id)
    if (!existing) return null
    const nextUrgent = existing.urgent ? 0 : 1
    this.db
      .prepare('UPDATE tasks SET urgent = ?, updated_at = ? WHERE id = ?')
      .run(nextUrgent, now, id)
    this.tasksRevision += 1
    return this.getTaskById(id)
  }

  updateTask(input: UpdateTaskInput, now: number = Date.now()): TaskItem | null {
    const existing = this.getTaskById(input.id)
    if (!existing) return null
    const startTime = input.kind === 'anytime' ? null : input.startTime
    const endTime = input.kind === 'range' ? input.endTime : null
    const scheduleChanged =
      existing.workDate !== input.workDate ||
      existing.kind !== input.kind ||
      existing.startTime !== startTime ||
      existing.endTime !== endTime

    this.db
      .prepare(`
        UPDATE tasks
        SET title = ?,
            kind = ?,
            work_date = ?,
            start_time = ?,
            end_time = ?,
            repeat_rule = ?,
            urgent = ?,
            image_path = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        input.title,
        input.kind,
        input.workDate,
        startTime,
        endTime,
        input.repeatRule,
        input.urgent ? 1 : 0,
        input.imagePath ?? null,
        now,
        input.id
      )

    if (scheduleChanged) {
      this.clearReminderState('task', input.id)
    }
    this.tasksRevision += 1
    return this.getTaskById(input.id)
  }

  uncompleteTask(id: string, spawnedTaskId?: string | null, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE tasks SET status = 'open', completed_at = NULL, updated_at = ? WHERE id = ?")
      .run(now, id)
    let deletedSpawned = false
    if (spawnedTaskId) {
      // 软删除而非硬 DELETE，确保跨端同步能正确传播撤回状态
      const delRes = this.db
        .prepare("UPDATE tasks SET status = 'dismissed', updated_at = ? WHERE id = ? AND status = 'open'")
        .run(now, spawnedTaskId)
      deletedSpawned = Number(delRes.changes) > 0
      if (deletedSpawned) this.clearReminderState('task', spawnedTaskId)
    }
    if (Number(res.changes) > 0 || deletedSpawned) {
      this.tasksRevision += 1
    }
    return Number(res.changes) > 0
  }

  softDeleteTask(id: string, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE tasks SET status = 'dismissed', updated_at = ? WHERE id = ? AND status != 'dismissed'")
      .run(now, id)
    if (Number(res.changes) > 0) {
      this.clearReminderState('task', id)
      this.tasksRevision += 1
      return true
    }
    return false
  }

  restoreTask(id: string, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE tasks SET status = 'open', completed_at = NULL, updated_at = ? WHERE id = ?")
      .run(now, id)
    if (Number(res.changes) > 0) {
      this.tasksRevision += 1
      return true
    }
    return false
  }

  deferTaskToDate(id: string, targetDate: string, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE tasks SET work_date = ?, updated_at = ? WHERE id = ? AND status = 'open'")
      .run(targetDate, now, id)
    if (Number(res.changes) > 0) {
      this.tasksRevision += 1
      return true
    }
    return false
  }

  deferAllOverdueToDate(
    todayWorkDate: string,
    now: number = Date.now()
  ): { count: number; entries: { id: string; prevWorkDate: string }[] } {
    const rows = this.db
      .prepare("SELECT id, work_date FROM tasks WHERE status = 'open' AND work_date < ?")
      .all(todayWorkDate) as SqlRow[]
    const entries = rows.map((r) => ({ id: asStr(r['id']), prevWorkDate: asStr(r['work_date']) }))
    if (entries.length === 0) return { count: 0, entries: [] }

    const res = this.db
      .prepare("UPDATE tasks SET work_date = ?, updated_at = ? WHERE status = 'open' AND work_date < ?")
      .run(todayWorkDate, now, todayWorkDate)
    if (Number(res.changes) > 0) {
      this.tasksRevision += 1
    }
    return { count: Number(res.changes), entries }
  }

  restoreTaskWorkDates(entries: { id: string; prevWorkDate: string }[], now: number = Date.now()): void {
    if (entries.length === 0) return
    const stmt = this.db.prepare('UPDATE tasks SET work_date = ?, updated_at = ? WHERE id = ?')
    for (const entry of entries) {
      stmt.run(entry.prevWorkDate, now, entry.id)
    }
    this.tasksRevision += 1
  }

  listOpenTimedTasks(): TaskItem[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status = 'open' AND kind != 'anytime' AND start_time IS NOT NULL
        ORDER BY work_date ASC, start_time ASC
      `)
      .all() as SqlRow[]
    return rows.map(mapTaskRow)
  }

  listOpenAllDayTasksForDate(workDate: string): TaskItem[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status = 'open' AND kind = 'anytime' AND work_date = ?
        ORDER BY urgent DESC, created_at ASC
      `)
      .all(workDate) as SqlRow[]
    return rows.map(mapTaskRow)
  }

  listOpenOverdueTasks(todayWorkDate: string): TaskItem[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM tasks
        WHERE status = 'open' AND work_date < ?
        ORDER BY work_date ASC, urgent DESC, created_at ASC
      `)
      .all(todayWorkDate) as SqlRow[]
    return rows.map(mapTaskRow)
  }

  listReminderStates(entityType: 'task' | 'anime' | 'allday'): Map<string, ReminderStateRow> {
    const rows = this.db
      .prepare('SELECT * FROM reminder_state WHERE entity_type = ?')
      .all(entityType) as SqlRow[]
    const map = new Map<string, ReminderStateRow>()
    for (const r of rows) {
      const entityId = asStr(r['entity_id'])
      map.set(entityId, {
        entityType: asStr(r['entity_type']) as 'task' | 'anime' | 'allday',
        entityId,
        snoozedUntil: asNullableNum(r['snoozed_until']),
        lastFiredAt: asNullableNum(r['last_fired_at']),
        fireCount: asNum(r['fire_count'])
      })
    }
    return map
  }

  markReminderFired(
    entityType: 'task' | 'anime' | 'allday',
    entityId: string,
    nowMs: number = Date.now()
  ): void {
    this.db
      .prepare(`
        INSERT INTO reminder_state (entity_type, entity_id, snoozed_until, last_fired_at, fire_count)
        VALUES (?, ?, NULL, ?, 1)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          snoozed_until = NULL,
          last_fired_at = excluded.last_fired_at,
          fire_count = reminder_state.fire_count + 1
      `)
      .run(entityType, entityId, nowMs)
  }

  snoozeReminder(
    entityType: 'task' | 'anime' | 'allday',
    entityId: string,
    snoozeUntilMs: number
  ): void {
    this.db
      .prepare(`
        INSERT INTO reminder_state (entity_type, entity_id, snoozed_until, last_fired_at, fire_count)
        VALUES (?, ?, ?, NULL, 0)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          snoozed_until = excluded.snoozed_until
      `)
      .run(entityType, entityId, snoozeUntilMs)
  }

  clearReminderState(entityType: 'task' | 'anime' | 'allday', entityId: string): void {
    this.db
      .prepare('DELETE FROM reminder_state WHERE entity_type = ? AND entity_id = ?')
      .run(entityType, entityId)
  }

  listActiveNotes(): NoteItem[] {
    const rows = this.db
      .prepare("SELECT * FROM notes WHERE status = 'active' ORDER BY created_at DESC")
      .all() as SqlRow[]
    return rows.map(mapNoteRow)
  }

  listArchivedNotes(limit = 20): NoteItem[] {
    const rows = this.db
      .prepare("SELECT * FROM notes WHERE status = 'archived' ORDER BY updated_at DESC LIMIT ?")
      .all(limit) as SqlRow[]
    return rows.map(mapNoteRow)
  }

  pickRevisitNote(now: number = Date.now()): NoteItem | null {
    const dayAgo = now - 24 * 3600 * 1000
    const older = this.db
      .prepare("SELECT * FROM notes WHERE status = 'active' AND created_at <= ? ORDER BY created_at ASC LIMIT 1")
      .get(dayAgo) as SqlRow | undefined
    if (older) return mapNoteRow(older)

    const fallback = this.db
      .prepare("SELECT * FROM notes WHERE status = 'active' ORDER BY created_at ASC LIMIT 1")
      .get() as SqlRow | undefined
    return fallback ? mapNoteRow(fallback) : null
  }

  getNoteById(id: string): NoteItem | null {
    const row = this.db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as SqlRow | undefined
    return row ? mapNoteRow(row) : null
  }

  createNote(input: CreateNoteInput, now: number = Date.now()): NoteItem {
    const id = `n-${randomUUID()}`
    const createdAt = input.createdAt ?? now
    this.db
      .prepare(`
        INSERT INTO notes
          (id, content, url, image_path, status, archived_md_path, promoted_task_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', NULL, NULL, ?, ?)
      `)
      .run(id, input.content, input.url ?? null, input.imagePath ?? null, createdAt, now)
    return this.getNoteById(id)!
  }

  markNotePromoted(noteId: string, taskId: string, now: number = Date.now()): void {
    this.db
      .prepare("UPDATE notes SET status = 'promoted', promoted_task_id = ?, updated_at = ? WHERE id = ?")
      .run(taskId, now, noteId)
  }

  unpromoteNote(noteId: string, taskId: string, now: number = Date.now()): void {
    this.db
      .prepare("UPDATE notes SET status = 'active', promoted_task_id = NULL, updated_at = ? WHERE id = ?")
      .run(now, noteId)
    this.softDeleteTask(taskId, now)
  }

  markNoteArchived(noteId: string, mdFileName: string, now: number = Date.now()): void {
    this.db
      .prepare("UPDATE notes SET status = 'archived', archived_md_path = ?, updated_at = ? WHERE id = ?")
      .run(mdFileName, now, noteId)
  }

  dismissNote(id: string, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE notes SET status = 'dismissed', updated_at = ? WHERE id = ? AND status = 'active'")
      .run(now, id)
    return Number(res.changes) > 0
  }

  restoreNote(id: string, now: number = Date.now()): boolean {
    const res = this.db
      .prepare("UPDATE notes SET status = 'active', updated_at = ? WHERE id = ?")
      .run(now, id)
    return Number(res.changes) > 0
  }

  listAnime(): AnimeItem[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM anime_subscriptions ORDER BY pinned DESC, weekday ASC, air_time ASC, updated_at DESC'
      )
      .all() as SqlRow[]
    return rows.map(mapAnimeRow)
  }

  getAnimeById(id: string): AnimeItem | null {
    const row = this.db.prepare('SELECT * FROM anime_subscriptions WHERE id = ?').get(id) as
      | SqlRow
      | undefined
    return row ? mapAnimeRow(row) : null
  }

  upsertAnimeFromBangumi(input: UpsertAnimeInput, now: number = Date.now()): AnimeItem {
    const existingRow = this.db
      .prepare('SELECT * FROM anime_subscriptions WHERE bgm_subject_id = ? OR id = ? LIMIT 1')
      .get(input.bgmSubjectId, input.id ?? `bgm-${input.bgmSubjectId}`) as SqlRow | undefined

    if (existingRow) {
      const existing = mapAnimeRow(existingRow)
      this.clearSyncTombstone('anime', existing.id)
      const nextTotal = Math.max(existing.totalEp, input.totalEp ?? 0)
      const nextCurrent = Math.max(existing.currentEp, input.currentEp ?? 0, input.watchedEp ?? 0)
      const nextStatus: AnimeCollectionStatus =
        input.updateStatus && input.collectionStatus
          ? input.collectionStatus
          : existing.collectionStatus
      const rawWatched = Math.max(existing.watchedEp, input.watchedEp ?? 0)
      const nextWatched =
        nextStatus === 'completed' && nextTotal > 0
          ? nextTotal
          : Math.min(Math.max(nextTotal, nextCurrent), rawWatched)
      const nextMode: AnimeMode =
        input.updateMode && input.mode ? input.mode : existing.mode
      const nextAirDate = input.airDate || existing.airDate
      const shouldUpdateSchedule = Boolean(
        input.updateScheduleIfDefault && input.airTime && existing.airTime === '23:00'
      )
      const nextWeekday = shouldUpdateSchedule
        ? ((input.weekday % 7) + 7) % 7
        : existing.weekday
      const nextAirTime = shouldUpdateSchedule ? input.airTime! : existing.airTime
      const nextScore = input.score !== undefined ? input.score : existing.score
      const nextRank = input.rank !== undefined ? input.rank : existing.rank
      const nextUserRate = input.userRate !== undefined ? input.userRate : existing.userRate
      this.db
        .prepare(`
          UPDATE anime_subscriptions
          SET bgm_subject_id = ?,
              title = ?,
              poster_url = COALESCE(?, poster_url),
              mode = ?,
              collection_status = ?,
              air_date = ?,
              weekday = ?,
              air_time = ?,
              total_ep = ?,
              current_ep = ?,
              watched_ep = ?,
              score = ?,
              rank = ?,
              user_rate = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(
          input.bgmSubjectId,
          input.title,
          input.posterUrl ?? null,
          nextMode,
          nextStatus,
          nextAirDate,
          nextWeekday,
          nextAirTime,
          nextTotal,
          nextCurrent,
          nextWatched,
          nextScore,
          nextRank,
          nextUserRate,
          now,
          existing.id
        )
      if (nextStatus !== 'watching' || nextMode !== 'airing') {
        this.clearReminderState('anime', existing.id)
      }
      return this.getAnimeById(existing.id)!
    }

    const id = input.id ?? `bgm-${input.bgmSubjectId}`
    this.clearSyncTombstone('anime', id)
    const totalEp = input.totalEp && input.totalEp > 0 ? input.totalEp : 12
    const collectionStatus: AnimeCollectionStatus = input.collectionStatus ?? 'watching'
    const watchedEp =
      collectionStatus === 'completed'
        ? totalEp
        : Math.max(0, Math.min(totalEp, input.watchedEp ?? 0))
    const currentEp = Math.max(watchedEp, input.currentEp ?? (collectionStatus === 'completed' ? totalEp : 1))
    const mode: AnimeMode = input.mode ?? 'airing'
    const airDate = input.airDate ?? ''
    this.db
      .prepare(`
        INSERT INTO anime_subscriptions
          (id, bgm_subject_id, title, poster_key, poster_url, mode, collection_status, air_date, weekday, air_time, sub_offset_min, current_ep, watched_ep, total_ep, score, rank, user_rate, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.bgmSubjectId,
        input.title,
        input.posterKey ?? 'frieren',
        input.posterUrl ?? null,
        mode,
        collectionStatus,
        airDate,
        ((input.weekday % 7) + 7) % 7,
        input.airTime ?? '23:00',
        input.subOffsetMin ?? 60,
        currentEp,
        watchedEp,
        totalEp,
        input.score ?? null,
        input.rank ?? null,
        input.userRate ?? null,
        now
      )
    return this.getAnimeById(id)!
  }

  /**
   * 事务批量写入同步结果，避免数百条收藏逐条落盘造成卡顿。
   */
  upsertAnimeBatch(inputs: UpsertAnimeInput[], now: number = Date.now()): AnimeItem[] {
    if (inputs.length === 0) return []
    const out: AnimeItem[] = []
    this.db.exec('BEGIN;')
    try {
      for (const input of inputs) {
        out.push(this.upsertAnimeFromBangumi(input, now))
      }
      this.db.exec('COMMIT;')
    } catch (err) {
      this.db.exec('ROLLBACK;')
      throw err
    }
    return out
  }

  updateAnimeCollectionStatus(
    id: string,
    status: AnimeCollectionStatus,
    now: number = Date.now()
  ): AnimeItem | null {
    const existing = this.getAnimeById(id)
    if (!existing) return null
    const watchedEp =
      status === 'completed' && existing.totalEp > 0
        ? existing.totalEp
        : existing.watchedEp
    const pinned = status === 'watching' ? (existing.pinned ? 1 : 0) : 0
    this.db
      .prepare(`
        UPDATE anime_subscriptions
        SET collection_status = ?, watched_ep = ?, pinned = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(status, watchedEp, pinned, now, id)
    if (status !== 'watching') {
      this.clearReminderState('anime', id)
    }
    return this.getAnimeById(id)
  }

  updateAnimeSchedule(
    id: string,
    patch: {
      mode?: AnimeMode
      weekday?: number
      airTime?: string
      subOffsetMin?: number
      currentEp?: number
      pinned?: boolean
    },
    now: number = Date.now()
  ): AnimeItem | null {
    const existing = this.getAnimeById(id)
    if (!existing) return null
    const mode: AnimeMode =
      patch.mode === 'backlog' || patch.mode === 'airing' ? patch.mode : existing.mode
    const weekday =
      typeof patch.weekday === 'number' ? ((patch.weekday % 7) + 7) % 7 : existing.weekday
    const airTime =
      typeof patch.airTime === 'string' && /^\d{2}:\d{2}$/.test(patch.airTime)
        ? patch.airTime
        : existing.airTime
    const subOffsetMin =
      typeof patch.subOffsetMin === 'number'
        ? Math.max(0, Math.min(720, Math.round(patch.subOffsetMin)))
        : existing.subOffsetMin
    const currentEp =
      typeof patch.currentEp === 'number'
        ? Math.max(0, Math.round(patch.currentEp))
        : existing.currentEp
    const pinned = typeof patch.pinned === 'boolean' ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0

    this.db
      .prepare(`
        UPDATE anime_subscriptions
        SET mode = ?, weekday = ?, air_time = ?, sub_offset_min = ?, current_ep = ?, pinned = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(mode, weekday, airTime, subOffsetMin, currentEp, pinned, now, id)
    if (mode === 'backlog') {
      this.clearReminderState('anime', id)
    }
    return this.getAnimeById(id)
  }

  deleteAnime(id: string, now: number = Date.now()): AnimeItem | null {
    const existing = this.getAnimeById(id)
    if (!existing) return null
    this.db.prepare('DELETE FROM anime_subscriptions WHERE id = ?').run(id)
    this.clearReminderState('anime', id)
    this.recordSyncTombstone('anime', id, now)
    return existing
  }

  restoreAnime(item: AnimeItem, now: number = Date.now()): void {
    this.clearSyncTombstone('anime', item.id)
    this.db
      .prepare(`
        INSERT OR REPLACE INTO anime_subscriptions
          (id, bgm_subject_id, title, poster_key, poster_url, mode, collection_status, air_date, weekday, air_time, sub_offset_min, current_ep, watched_ep, total_ep, score, rank, user_rate, pinned, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        item.id,
        item.bgmSubjectId,
        item.title,
        item.posterKey,
        item.posterUrl,
        item.mode,
        item.collectionStatus,
        item.airDate,
        item.weekday,
        item.airTime,
        item.subOffsetMin,
        item.currentEp,
        item.watchedEp,
        item.totalEp,
        item.score,
        item.rank,
        item.userRate,
        item.pinned ? 1 : 0,
        now
      )
  }

  incrementAnimeWatched(id: string, now: number = Date.now()): AnimeItem | null {
    const existing = this.getAnimeById(id)
    if (!existing) return null
    if (existing.watchedEp < existing.totalEp) {
      this.db
        .prepare('UPDATE anime_subscriptions SET watched_ep = ?, updated_at = ? WHERE id = ?')
        .run(existing.watchedEp + 1, now, id)
      this.clearReminderState('anime', id)
    }
    return this.getAnimeById(id)
  }

  private ensurePetProfileRow(now: number = Date.now()): void {
    this.db
      .prepare(`
        INSERT OR IGNORE INTO pet_profile
          (id, snacks, total_fed, total_pets, affection_xp, companion_days, last_active_work_date, updated_at)
        VALUES (1, 3, 0, 0, 0, 1, NULL, ?)
      `)
      .run(now)
  }

  getPetProfile(): PetProfile {
    this.ensurePetProfileRow()
    const row = this.db.prepare('SELECT * FROM pet_profile WHERE id = 1').get() as SqlRow
    const xp = Math.max(0, asNum(row['affection_xp']))
    return {
      snacks: Math.max(0, asNum(row['snacks'])),
      totalFed: Math.max(0, asNum(row['total_fed'])),
      totalPets: Math.max(0, asNum(row['total_pets'])),
      affectionXp: xp,
      affectionLevel: computeAffectionLevel(xp),
      companionDays: Math.max(1, asNum(row['companion_days'])),
      lastActiveWorkDate: asNullableStr(row['last_active_work_date']),
      updatedAt: asNum(row['updated_at'])
    }
  }

  recordPetCompanionDay(workDate: string, now: number = Date.now()): PetProfile {
    const cur = this.getPetProfile()
    if (cur.lastActiveWorkDate !== workDate) {
      const nextDays = cur.lastActiveWorkDate ? cur.companionDays + 1 : 1
      this.db
        .prepare('UPDATE pet_profile SET companion_days = ?, last_active_work_date = ?, updated_at = ? WHERE id = 1')
        .run(nextDays, workDate, now)
    }
    return this.getPetProfile()
  }

  grantPetSnacks(delta: number, xpDelta = 0, now: number = Date.now()): PetProfile {
    this.ensurePetProfileRow(now)
    const safeDelta = Math.max(0, Math.round(delta))
    const safeXp = Math.max(0, Math.round(xpDelta))
    this.db
      .prepare('UPDATE pet_profile SET snacks = snacks + ?, affection_xp = affection_xp + ?, updated_at = ? WHERE id = 1')
      .run(safeDelta, safeXp, now)
    return this.getPetProfile()
  }

  consumePetSnackAndFeed(now: number = Date.now()): { fed: boolean; profile: PetProfile } {
    const cur = this.getPetProfile()
    if (cur.snacks <= 0) {
      return { fed: false, profile: cur }
    }
    this.db
      .prepare(`
        UPDATE pet_profile
        SET snacks = MAX(0, snacks - 1),
            total_fed = total_fed + 1,
            affection_xp = affection_xp + 6,
            updated_at = ?
        WHERE id = 1
      `)
      .run(now)
    return { fed: true, profile: this.getPetProfile() }
  }

  recordPetInteraction(xpDelta = 1, now: number = Date.now()): PetProfile {
    this.ensurePetProfileRow(now)
    const safeXp = Math.max(0, Math.round(xpDelta))
    this.db
      .prepare('UPDATE pet_profile SET total_pets = total_pets + 1, affection_xp = affection_xp + ?, updated_at = ? WHERE id = 1')
      .run(safeXp, now)
    return this.getPetProfile()
  }

  recordSyncTombstone(entityType: SyncEntityType, entityId: string, deletedAt: number = Date.now()): void {
    this.db
      .prepare(`
        INSERT INTO sync_tombstones (entity_type, entity_id, deleted_at)
        VALUES (?, ?, ?)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          deleted_at = MAX(sync_tombstones.deleted_at, excluded.deleted_at)
      `)
      .run(entityType, entityId, deletedAt)
  }

  clearSyncTombstone(entityType: SyncEntityType, entityId: string): void {
    this.db
      .prepare('DELETE FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?')
      .run(entityType, entityId)
  }

  listSettingsWithMeta(): SyncSettingEntry[] {
    const rows = this.db.prepare('SELECT key, value, updated_at FROM settings').all() as SqlRow[]
    const out: SyncSettingEntry[] = []
    for (const r of rows) {
      const key = asStr(r['key'])
      if (!isSyncAllowedSettingKey(key)) continue
      out.push({ key, value: asStr(r['value']), updatedAt: asNum(r['updated_at']) })
    }
    return out
  }

  exportSyncBundleSince(sinceMs: number): SyncBundle {
    const taskRows = this.db
      .prepare('SELECT * FROM tasks WHERE updated_at > ? ORDER BY updated_at ASC')
      .all(sinceMs) as SqlRow[]
    const noteRows = this.db
      .prepare('SELECT * FROM notes WHERE updated_at > ? ORDER BY updated_at ASC')
      .all(sinceMs) as SqlRow[]
    const animeRows = this.db
      .prepare('SELECT * FROM anime_subscriptions WHERE updated_at > ? ORDER BY updated_at ASC')
      .all(sinceMs) as SqlRow[]
    const tombRows = this.db
      .prepare('SELECT entity_type, entity_id, deleted_at FROM sync_tombstones WHERE deleted_at > ? ORDER BY deleted_at ASC')
      .all(sinceMs) as SqlRow[]
    const settings = this.listSettingsWithMeta().filter((s) => s.updatedAt > sinceMs)

    return {
      tasks: taskRows.map(mapTaskRow),
      notes: noteRows.map(mapNoteRow),
      anime: animeRows.map(mapAnimeRow),
      tombstones: tombRows.map((r) => ({
        entityType: asStr(r['entity_type']) as SyncEntityType,
        entityId: asStr(r['entity_id']),
        deletedAt: asNum(r['deleted_at'])
      })),
      settings
    }
  }

  listAllReferencedAttachments(): string[] {
    const taskRows = this.db
      .prepare('SELECT image_path FROM tasks WHERE image_path IS NOT NULL')
      .all() as SqlRow[]
    const noteRows = this.db
      .prepare('SELECT image_path FROM notes WHERE image_path IS NOT NULL')
      .all() as SqlRow[]
    return collectReferencedAttachments(
      taskRows.map((r) => ({ imagePath: asNullableStr(r['image_path']) })),
      noteRows.map((r) => ({ imagePath: asNullableStr(r['image_path']) }))
    )
  }

  applyRemoteSyncBundle(
    bundle: SyncBundle,
    nowMs: number = Date.now()
  ): {
    changedTasks: boolean
    changedNotes: boolean
    changedAnime: boolean
    changedSettings: boolean
    changedSettingKeys: string[]
    referencedAttachments: string[]
  } {
    let changedTasks = false
    let changedNotes = false
    let changedAnime = false
    const changedSettingKeys: string[] = []

    const existingTombRows = this.db
      .prepare('SELECT entity_type, entity_id, deleted_at FROM sync_tombstones')
      .all() as SqlRow[]
    const localTombs: SyncTombstone[] = existingTombRows.map((r) => ({
      entityType: asStr(r['entity_type']) as SyncEntityType,
      entityId: asStr(r['entity_id']),
      deletedAt: asNum(r['deleted_at'])
    }))
    const tombMap = buildTombstoneMap([...localTombs, ...(bundle.tombstones ?? [])])

    this.db.exec('BEGIN;')
    try {
      for (const tomb of bundle.tombstones ?? []) {
        if (!tomb?.entityId || !['task', 'note', 'anime'].includes(tomb.entityType)) continue
        const prev = localTombs.find(
          (l) => l.entityType === tomb.entityType && l.entityId === tomb.entityId
        )
        if (!prev || tomb.deletedAt > prev.deletedAt) {
          this.recordSyncTombstone(tomb.entityType, tomb.entityId, tomb.deletedAt)
        }
        if (tomb.entityType === 'anime') {
          const r = this.db
            .prepare('DELETE FROM anime_subscriptions WHERE id = ? AND updated_at <= ?')
            .run(tomb.entityId, tomb.deletedAt)
          if (Number(r.changes) > 0) {
            this.clearReminderState('anime', tomb.entityId)
            changedAnime = true
          }
        } else if (tomb.entityType === 'task') {
          const r = this.db
            .prepare('DELETE FROM tasks WHERE id = ? AND updated_at <= ?')
            .run(tomb.entityId, tomb.deletedAt)
          if (Number(r.changes) > 0) {
            this.clearReminderState('task', tomb.entityId)
            changedTasks = true
          }
        } else if (tomb.entityType === 'note') {
          const r = this.db
            .prepare('DELETE FROM notes WHERE id = ? AND updated_at <= ?')
            .run(tomb.entityId, tomb.deletedAt)
          if (Number(r.changes) > 0) changedNotes = true
        }
      }

      const taskStmt = this.db.prepare(`
        INSERT INTO tasks (
          id, title, kind, work_date, start_time, end_time, repeat_rule,
          urgent, image_path, status, source_note_id, created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          kind = excluded.kind,
          work_date = excluded.work_date,
          start_time = excluded.start_time,
          end_time = excluded.end_time,
          repeat_rule = excluded.repeat_rule,
          urgent = excluded.urgent,
          image_path = excluded.image_path,
          status = excluded.status,
          source_note_id = excluded.source_note_id,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          completed_at = excluded.completed_at
      `)
      for (const task of bundle.tasks ?? []) {
        const tombAt = tombMap.get(`task:${task.id}`)
        if (tombAt !== undefined && tombAt >= task.updatedAt) continue
        const existing = this.getTaskById(task.id)
        if (existing) {
          if (existing.updatedAt > task.updatedAt) continue
          if (
            existing.updatedAt === task.updatedAt &&
            !(existing.status === 'open' && task.status !== 'open')
          ) {
            continue
          }
        }
        taskStmt.run(
          task.id,
          task.title,
          task.kind,
          task.workDate,
          task.startTime ?? null,
          task.endTime ?? null,
          task.repeatRule ?? 'none',
          task.urgent ? 1 : 0,
          task.imagePath ?? null,
          task.status,
          task.sourceNoteId ?? null,
          task.createdAt,
          task.updatedAt,
          task.completedAt ?? null
        )
        if (
          task.status !== 'open' ||
          (existing &&
            (existing.workDate !== task.workDate ||
              existing.kind !== task.kind ||
              existing.startTime !== task.startTime ||
              existing.endTime !== task.endTime))
        ) {
          this.clearReminderState('task', task.id)
        }
        changedTasks = true
      }

      // 防止双端离线同时完成重复任务导致次日出现重复开放任务
      if (changedTasks) {
        const openRepeatRows = this.db
          .prepare("SELECT * FROM tasks WHERE status = 'open' AND repeat_rule != 'none'")
          .all() as SqlRow[]
        const deduped = dedupeRepeatOpenTasks(openRepeatRows.map(mapTaskRow), nowMs)
        if (deduped.dismissedIds.length > 0) {
          const dismissStmt = this.db.prepare(
            "UPDATE tasks SET status = 'dismissed', updated_at = ? WHERE id = ?"
          )
          for (const id of deduped.dismissedIds) {
            dismissStmt.run(nowMs, id)
            this.clearReminderState('task', id)
          }
        }
      }

      const noteStmt = this.db.prepare(`
        INSERT INTO notes (
          id, content, url, image_path, status, archived_md_path, promoted_task_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          content = excluded.content,
          url = excluded.url,
          image_path = excluded.image_path,
          status = excluded.status,
          archived_md_path = excluded.archived_md_path,
          promoted_task_id = excluded.promoted_task_id,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at
      `)
      for (const note of bundle.notes ?? []) {
        const tombAt = tombMap.get(`note:${note.id}`)
        if (tombAt !== undefined && tombAt >= note.updatedAt) continue
        const existing = this.getNoteById(note.id)
        if (existing && existing.updatedAt >= note.updatedAt) continue
        noteStmt.run(
          note.id,
          note.content,
          note.url ?? null,
          note.imagePath ?? null,
          note.status,
          note.archivedMdPath ?? null,
          note.promotedTaskId ?? null,
          note.createdAt,
          note.updatedAt
        )
        changedNotes = true
      }

      const animeStmt = this.db.prepare(`
        INSERT INTO anime_subscriptions (
          id, bgm_subject_id, title, poster_key, poster_url, mode, collection_status,
          air_date, weekday, air_time, sub_offset_min, current_ep, watched_ep, total_ep,
          score, rank, user_rate, pinned, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          bgm_subject_id = excluded.bgm_subject_id,
          title = excluded.title,
          poster_key = excluded.poster_key,
          poster_url = excluded.poster_url,
          mode = excluded.mode,
          collection_status = excluded.collection_status,
          air_date = excluded.air_date,
          weekday = excluded.weekday,
          air_time = excluded.air_time,
          sub_offset_min = excluded.sub_offset_min,
          current_ep = excluded.current_ep,
          watched_ep = excluded.watched_ep,
          total_ep = excluded.total_ep,
          score = excluded.score,
          rank = excluded.rank,
          user_rate = excluded.user_rate,
          pinned = excluded.pinned,
          updated_at = excluded.updated_at
      `)
      for (const item of bundle.anime ?? []) {
        const tombAt = tombMap.get(`anime:${item.id}`)
        if (tombAt !== undefined && tombAt >= item.updatedAt) continue
        const existing = this.getAnimeById(item.id)
        if (existing && existing.updatedAt >= item.updatedAt) continue
        if (typeof item.bgmSubjectId === 'number' && Number.isFinite(item.bgmSubjectId) && item.bgmSubjectId > 0) {
          const dupes = this.db
            .prepare('SELECT id, updated_at, watched_ep FROM anime_subscriptions WHERE bgm_subject_id = ? AND id != ?')
            .all(item.bgmSubjectId, item.id) as { id: string; updated_at: number; watched_ep: number }[]
          let skipIncoming = false
          for (const dup of dupes) {
            if (dup.updated_at > item.updatedAt || (dup.updated_at === item.updatedAt && dup.watched_ep > (item.watchedEp ?? 0))) {
              skipIncoming = true
              break
            }
            this.db.prepare('DELETE FROM anime_subscriptions WHERE id = ?').run(dup.id)
            this.recordSyncTombstone('anime', dup.id, Math.max(nowMs, item.updatedAt))
            this.clearReminderState('anime', dup.id)
          }
          if (skipIncoming) continue
        }
        this.clearSyncTombstone('anime', item.id)
        animeStmt.run(
          item.id,
          item.bgmSubjectId ?? null,
          item.title,
          item.posterKey || 'frieren',
          item.posterUrl ?? null,
          item.mode === 'backlog' ? 'backlog' : 'airing',
          item.collectionStatus,
          item.airDate || '',
          ((item.weekday % 7) + 7) % 7,
          item.airTime || '23:00',
          item.subOffsetMin ?? 60,
          item.currentEp ?? 1,
          item.watchedEp ?? 0,
          item.totalEp ?? 12,
          item.score ?? null,
          item.rank ?? null,
          item.userRate ?? null,
          item.pinned ? 1 : 0,
          item.updatedAt
        )
        if (item.collectionStatus !== 'watching' || item.mode !== 'airing') {
          this.clearReminderState('anime', item.id)
        }
        changedAnime = true
      }

      const settingRows = this.db
        .prepare('SELECT key, updated_at FROM settings')
        .all() as SqlRow[]
      const settingMeta = new Map<string, number>()
      for (const r of settingRows) settingMeta.set(asStr(r['key']), asNum(r['updated_at']))
      for (const entry of bundle.settings ?? []) {
        if (!isSyncAllowedSettingKey(entry.key)) continue
        const prevUpdated = settingMeta.get(entry.key) ?? -1
        if (entry.updatedAt <= prevUpdated) continue
        this.setSetting(entry.key, entry.value, entry.updatedAt)
        changedSettingKeys.push(entry.key)
      }

      this.db.exec('COMMIT;')
    } catch (err) {
      this.db.exec('ROLLBACK;')
      throw err
    }

    if (changedTasks) {
      this.tasksRevision += 1
    }

    return {
      changedTasks,
      changedNotes,
      changedAnime,
      changedSettings: changedSettingKeys.length > 0,
      changedSettingKeys,
      referencedAttachments: collectReferencedAttachments(bundle.tasks ?? [], bundle.notes ?? [])
    }
  }

  close(): void {
    this.db.close()
  }
}
