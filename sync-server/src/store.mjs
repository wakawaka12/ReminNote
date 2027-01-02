import { randomUUID } from 'node:crypto'

export const SYNC_ALLOWED_SETTING_KEYS = new Set([
  'dayBoundaryHour',
  'quietEnabled',
  'quietStart',
  'quietEnd',
  'allDayReminderIntervalHours',
  'allDayEvePreviewEnabled',
  'allDayMutedWorkDate',
  'bangumiUsername',
  'bangumiSyncTypes'
])

const MAX_FUTURE_SKEW_MS = 5 * 60_000

function clampTimestamp(raw, nowMs = Date.now()) {
  const n = Number(raw || nowMs)
  if (!Number.isFinite(n) || n <= 0) return nowMs
  return Math.min(n, nowMs + MAX_FUTURE_SKEW_MS)
}

const ATTACHMENT_FILE_RE = /^[a-zA-Z0-9._-]{1,128}$/

export function isSafeAttachmentFileName(fileName) {
  if (!fileName || typeof fileName !== 'string') return false
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) return false
  return ATTACHMENT_FILE_RE.test(fileName)
}

function getNextRepeatWorkDate(workDate, repeatRule) {
  if (!repeatRule || repeatRule === 'none' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return null
  const [y, m, d] = workDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(dt.getTime())) return null

  if (repeatRule === 'daily') {
    dt.setUTCDate(dt.getUTCDate() + 1)
  } else if (repeatRule === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7)
  } else if (repeatRule === 'weekday') {
    do {
      dt.setUTCDate(dt.getUTCDate() + 1)
    } while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6)
  } else {
    return null
  }
  return dt.toISOString().slice(0, 10)
}

function getNextWorkDayStartTimestamp(workDate, boundaryHour = 4) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return Date.now() + 12 * 3600 * 1000
  const [y, m, d] = workDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d + 1, boundaryHour, 0, 0, 0)
  return dt.getTime()
}

/**
 * 打开 SQLite 数据库：
 * - 在 VPS（Node 20）优先使用 better-sqlite3
 * - 在本机 Node 22.5+/24 跑单元测试若未安装原生模块，回退内置 node:sqlite
 */
export async function openSqlite(dbPath) {
  try {
    const mod = await import('better-sqlite3')
    const Database = mod.default
    const db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    return {
      engine: 'better-sqlite3',
      exec: (sql) => db.exec(sql),
      prepare: (sql) => db.prepare(sql),
      runTransaction: (fn) => db.transaction(fn)(),
      close: () => db.close()
    }
  } catch (err) {
    const nodeSqlite = await import('node:sqlite').catch(() => null)
    if (!nodeSqlite?.DatabaseSync) throw err
    const db = new nodeSqlite.DatabaseSync(dbPath)
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA foreign_keys = ON;')
    return {
      engine: 'node:sqlite',
      exec: (sql) => db.exec(sql),
      prepare: (sql) => db.prepare(sql),
      runTransaction: (fn) => {
        db.exec('BEGIN IMMEDIATE;')
        try {
          const result = fn()
          db.exec('COMMIT;')
          return result
        } catch (e) {
          db.exec('ROLLBACK;')
          throw e
        }
      },
      close: () => db.close()
    }
  }
}

function mapTask(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    kind: String(row.kind),
    workDate: String(row.work_date),
    startTime: row.start_time ?? null,
    endTime: row.end_time ?? null,
    repeatRule: String(row.repeat_rule),
    urgent: Number(row.urgent) === 1,
    imagePath: row.image_path ?? null,
    status: String(row.status),
    sourceNoteId: row.source_note_id ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    completedAt: row.completed_at === null || row.completed_at === undefined ? null : Number(row.completed_at)
  }
}

function mapNote(row) {
  return {
    id: String(row.id),
    content: String(row.content),
    url: row.url ?? null,
    imagePath: row.image_path ?? null,
    status: String(row.status),
    archivedMdPath: row.archived_md_path ?? null,
    promotedTaskId: row.promoted_task_id ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  }
}

function mapAnime(row) {
  return {
    id: String(row.id),
    bgmSubjectId: row.bgm_subject_id === null || row.bgm_subject_id === undefined ? null : Number(row.bgm_subject_id),
    title: String(row.title),
    posterKey: String(row.poster_key || 'frieren'),
    posterUrl: row.poster_url ?? null,
    mode: row.mode === 'backlog' ? 'backlog' : 'airing',
    collectionStatus:
      row.collection_status === 'wish' ||
      row.collection_status === 'on_hold' ||
      row.collection_status === 'completed'
        ? row.collection_status
        : 'watching',
    airDate: String(row.air_date || ''),
    weekday: Number(row.weekday ?? 5),
    airTime: String(row.air_time || '23:00'),
    subOffsetMin: Number(row.sub_offset_min ?? 60),
    currentEp: Number(row.current_ep ?? 1),
    watchedEp: Number(row.watched_ep ?? 0),
    totalEp: Number(row.total_ep ?? 12),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    rank: row.rank === null || row.rank === undefined ? null : Number(row.rank),
    userRate: row.user_rate === null || row.user_rate === undefined ? null : Number(row.user_rate),
    pinned: Number(row.pinned) === 1,
    updatedAt: Number(row.updated_at)
  }
}

export class SyncStore {
  constructor(db) {
    this.db = db
    this.migrate()
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      INSERT OR IGNORE INTO meta (key, value) VALUES ('server_seq', '0');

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
        completed_at INTEGER,
        server_seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_seq ON tasks(server_seq);
      CREATE INDEX IF NOT EXISTS idx_tasks_date_status ON tasks(work_date, status);

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        url TEXT,
        image_path TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        archived_md_path TEXT,
        promoted_task_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        server_seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notes_seq ON notes(server_seq);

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
        updated_at INTEGER NOT NULL,
        server_seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_anime_seq ON anime_subscriptions(server_seq);

      CREATE TABLE IF NOT EXISTS tombstones (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        server_seq INTEGER NOT NULL,
        PRIMARY KEY (entity_type, entity_id)
      );
      CREATE INDEX IF NOT EXISTS idx_tombstones_seq ON tombstones(server_seq);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        server_seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_settings_seq ON settings(server_seq);

      CREATE TABLE IF NOT EXISTS all_day_mutes (
        work_date TEXT PRIMARY KEY,
        muted_until INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        server_seq INTEGER NOT NULL
      );
    `)
    this.ensureColumn('tasks', 'urgent', 'INTEGER NOT NULL DEFAULT 0')
    this.ensureColumn('tasks', 'image_path', 'TEXT')
    this.ensureColumn('tasks', 'source_note_id', 'TEXT')
    this.ensureColumn('tasks', 'completed_at', 'INTEGER')
    this.ensureColumn('notes', 'url', 'TEXT')
    this.ensureColumn('notes', 'image_path', 'TEXT')
    this.ensureColumn('notes', 'archived_md_path', 'TEXT')
    this.ensureColumn('notes', 'promoted_task_id', 'TEXT')
    this.ensureColumn('anime_subscriptions', 'poster_url', 'TEXT')
    this.ensureColumn('anime_subscriptions', 'collection_status', "TEXT NOT NULL DEFAULT 'watching'")
    this.ensureColumn('anime_subscriptions', 'air_date', "TEXT NOT NULL DEFAULT ''")
    this.ensureColumn('anime_subscriptions', 'score', 'REAL')
    this.ensureColumn('anime_subscriptions', 'rank', 'INTEGER')
    this.ensureColumn('anime_subscriptions', 'user_rate', 'INTEGER')
    this.ensureColumn('anime_subscriptions', 'pinned', 'INTEGER NOT NULL DEFAULT 0')
  }

  ensureColumn(table, column, definition) {
    const rows = this.db.prepare(`PRAGMA table_info(${table})`).all()
    if (rows.some((r) => String(r.name) === column)) return
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }

  getCurrentSeq() {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'server_seq'").get()
    return row ? Number(row.value) : 0
  }

  nextSeq() {
    const next = this.getCurrentSeq() + 1
    this.db.prepare("UPDATE meta SET value = ? WHERE key = 'server_seq'").run(String(next))
    return next
  }

  getTombstone(entityType, entityId) {
    const row = this.db
      .prepare('SELECT deleted_at FROM tombstones WHERE entity_type = ? AND entity_id = ?')
      .get(entityType, entityId)
    return row ? Number(row.deleted_at) : null
  }

  listReferencedAttachments() {
    const out = new Set()
    for (const r of this.db.prepare('SELECT image_path FROM tasks WHERE image_path IS NOT NULL').all()) {
      if (isSafeAttachmentFileName(r.image_path)) out.add(r.image_path)
    }
    for (const r of this.db.prepare('SELECT image_path FROM notes WHERE image_path IS NOT NULL').all()) {
      if (isSafeAttachmentFileName(r.image_path)) out.add(r.image_path)
    }
    return Array.from(out)
  }

  upsertTombstone(tomb, nowMs = Date.now()) {
    if (!tomb || !['task', 'note', 'anime'].includes(tomb.entityType) || !tomb.entityId) return false
    const deletedAt = clampTimestamp(tomb.deletedAt, nowMs)
    if (!Number.isFinite(deletedAt) || deletedAt <= 0) return false
    const existing = this.getTombstone(tomb.entityType, tomb.entityId)
    if (existing !== null && existing >= deletedAt) return false

    const seq = this.nextSeq()
    this.db
      .prepare(`
        INSERT INTO tombstones (entity_type, entity_id, deleted_at, server_seq)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          deleted_at = excluded.deleted_at,
          server_seq = excluded.server_seq
      `)
      .run(tomb.entityType, String(tomb.entityId), deletedAt, seq)

    // 同步清理旧记录（若 updated_at <= deletedAt）
    const table =
      tomb.entityType === 'task'
        ? 'tasks'
        : tomb.entityType === 'note'
          ? 'notes'
          : 'anime_subscriptions'
    this.db
      .prepare(`DELETE FROM ${table} WHERE id = ? AND updated_at <= ?`)
      .run(String(tomb.entityId), deletedAt)
    return true
  }

  upsertTask(task, nowMs = Date.now()) {
    if (!task?.id || !task.title || !task.workDate) return false
    const updatedAt = clampTimestamp(task.updatedAt, nowMs)
    const tombAt = this.getTombstone('task', task.id)
    if (tombAt !== null && tombAt >= updatedAt) return false

    const existing = this.db.prepare('SELECT updated_at, status FROM tasks WHERE id = ?').get(task.id)
    if (existing) {
      const exUpdated = Number(existing.updated_at)
      if (exUpdated > updatedAt) return false
      if (exUpdated === updatedAt && !(existing.status === 'open' && task.status !== 'open')) {
        return false
      }
    }

    const seq = this.nextSeq()
    this.db
      .prepare(`
        INSERT INTO tasks (
          id, title, kind, work_date, start_time, end_time, repeat_rule,
          urgent, image_path, status, source_note_id, created_at, updated_at, completed_at, server_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          completed_at = excluded.completed_at,
          server_seq = excluded.server_seq
      `)
      .run(
        String(task.id),
        String(task.title),
        task.kind === 'time' || task.kind === 'range' ? task.kind : 'anytime',
        String(task.workDate),
        task.startTime ?? null,
        task.endTime ?? null,
        task.repeatRule || 'none',
        task.urgent ? 1 : 0,
        isSafeAttachmentFileName(task.imagePath) ? task.imagePath : null,
        task.status === 'done' || task.status === 'dismissed' ? task.status : 'open',
        task.sourceNoteId ?? null,
        Number(task.createdAt || updatedAt),
        updatedAt,
        task.completedAt === null || task.completedAt === undefined ? null : Number(task.completedAt),
        seq
      )
    return true
  }

  dedupeRepeatOpenTasks(nowMs) {
    const rows = this.db
      .prepare(`
        SELECT id, title, work_date, start_time, repeat_rule, created_at, updated_at
        FROM tasks
        WHERE status = 'open' AND repeat_rule != 'none'
      `)
      .all()
    const groups = new Map()
    for (const r of rows) {
      const key = `${r.work_date}\u0000${String(r.title).trim()}\u0000${r.start_time ?? ''}\u0000${r.repeat_rule}`
      const arr = groups.get(key)
      if (arr) arr.push(r)
      else groups.set(key, [r])
    }
    const updateStmt = this.db.prepare(
      "UPDATE tasks SET status = 'dismissed', updated_at = ?, server_seq = ? WHERE id = ?"
    )
    for (const group of groups.values()) {
      if (group.length <= 1) continue
      group.sort((a, b) => {
        const diff = Number(a.created_at) - Number(b.created_at)
        return diff !== 0 ? diff : String(a.id).localeCompare(String(b.id))
      })
      for (let i = 1; i < group.length; i++) {
        const seq = this.nextSeq()
        updateStmt.run(Math.max(Number(group[i].updated_at), nowMs), seq, group[i].id)
      }
    }
  }

  upsertNote(note, nowMs = Date.now()) {
    if (!note?.id || typeof note.content !== 'string') return false
    const updatedAt = clampTimestamp(note.updatedAt, nowMs)
    const tombAt = this.getTombstone('note', note.id)
    if (tombAt !== null && tombAt >= updatedAt) return false

    const existing = this.db.prepare('SELECT updated_at FROM notes WHERE id = ?').get(note.id)
    if (existing && Number(existing.updated_at) >= updatedAt) return false

    const seq = this.nextSeq()
    this.db
      .prepare(`
        INSERT INTO notes (
          id, content, url, image_path, status, archived_md_path, promoted_task_id, created_at, updated_at, server_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          content = excluded.content,
          url = excluded.url,
          image_path = excluded.image_path,
          status = excluded.status,
          archived_md_path = excluded.archived_md_path,
          promoted_task_id = excluded.promoted_task_id,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          server_seq = excluded.server_seq
      `)
      .run(
        String(note.id),
        note.content,
        note.url ?? null,
        isSafeAttachmentFileName(note.imagePath) ? note.imagePath : null,
        note.status === 'promoted' || note.status === 'archived' || note.status === 'dismissed'
          ? note.status
          : 'active',
        note.archivedMdPath ?? null,
        note.promotedTaskId ?? null,
        Number(note.createdAt || updatedAt),
        updatedAt,
        seq
      )
    return true
  }

  upsertAnime(item, nowMs = Date.now()) {
    if (!item?.id || !item.title) return false
    const updatedAt = clampTimestamp(item.updatedAt, nowMs)
    const tombAt = this.getTombstone('anime', item.id)
    if (tombAt !== null && tombAt >= updatedAt) return false

    const existing = this.db.prepare('SELECT updated_at FROM anime_subscriptions WHERE id = ?').get(item.id)
    if (existing && Number(existing.updated_at) >= updatedAt) return false

    const subjectId =
      item.bgmSubjectId === null || item.bgmSubjectId === undefined ? null : Number(item.bgmSubjectId)
    if (subjectId !== null && Number.isFinite(subjectId) && subjectId > 0) {
      const dupes = this.db
        .prepare('SELECT id, updated_at, watched_ep FROM anime_subscriptions WHERE bgm_subject_id = ? AND id != ?')
        .all(subjectId, String(item.id))
      for (const dup of dupes) {
        const dupUpdated = Number(dup.updated_at)
        const dupWatched = Number(dup.watched_ep || 0)
        const incomingWatched = Number(item.watchedEp ?? 0)
        if (dupUpdated > updatedAt || (dupUpdated === updatedAt && dupWatched > incomingWatched)) {
          return false
        }
        const delSeq = this.nextSeq()
        this.db.prepare('DELETE FROM anime_subscriptions WHERE id = ?').run(String(dup.id))
        this.db
          .prepare(`
            INSERT INTO tombstones (entity_type, entity_id, deleted_at, server_seq)
            VALUES ('anime', ?, ?, ?)
            ON CONFLICT(entity_type, entity_id) DO UPDATE SET
              deleted_at = MAX(deleted_at, excluded.deleted_at),
              server_seq = excluded.server_seq
          `)
          .run(String(dup.id), updatedAt, delSeq)
      }
    }

    const seq = this.nextSeq()
    this.db
      .prepare(`
        INSERT INTO anime_subscriptions (
          id, bgm_subject_id, title, poster_key, poster_url, mode, collection_status,
          air_date, weekday, air_time, sub_offset_min, current_ep, watched_ep, total_ep,
          score, rank, user_rate, pinned, updated_at, server_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          updated_at = excluded.updated_at,
          server_seq = excluded.server_seq
      `)
      .run(
        String(item.id),
        item.bgmSubjectId === null || item.bgmSubjectId === undefined ? null : Number(item.bgmSubjectId),
        String(item.title),
        String(item.posterKey || 'frieren'),
        item.posterUrl ?? null,
        item.mode === 'backlog' ? 'backlog' : 'airing',
        item.collectionStatus === 'wish' ||
          item.collectionStatus === 'on_hold' ||
          item.collectionStatus === 'completed'
          ? item.collectionStatus
          : 'watching',
        String(item.airDate || ''),
        Number(item.weekday ?? 5),
        String(item.airTime || '23:00'),
        Number(item.subOffsetMin ?? 60),
        Number(item.currentEp ?? 1),
        Number(item.watchedEp ?? 0),
        Number(item.totalEp ?? 12),
        item.score === null || item.score === undefined ? null : Number(item.score),
        item.rank === null || item.rank === undefined ? null : Number(item.rank),
        item.userRate === null || item.userRate === undefined ? null : Number(item.userRate),
        item.pinned ? 1 : 0,
        updatedAt,
        seq
      )
    return true
  }

  upsertSetting(entry, nowMs = Date.now()) {
    if (!entry?.key || !SYNC_ALLOWED_SETTING_KEYS.has(entry.key)) return false
    const updatedAt = clampTimestamp(entry.updatedAt, nowMs)
    const existing = this.db.prepare('SELECT updated_at FROM settings WHERE key = ?').get(entry.key)
    if (existing && Number(existing.updated_at) >= updatedAt) return false

    const seq = this.nextSeq()
    this.db
      .prepare(`
        INSERT INTO settings (key, value, updated_at, server_seq)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at,
          server_seq = excluded.server_seq
      `)
      .run(entry.key, String(entry.value ?? ''), updatedAt, seq)
    return true
  }

  applySync(payload, nowMs = Date.now()) {
    const incomingCursor = Math.max(0, Number(payload?.cursor || 0))
    const changes = payload?.changes || {}
    return this.db.runTransaction(() => {
      for (const tomb of Array.isArray(changes.tombstones) ? changes.tombstones : []) {
        this.upsertTombstone(tomb, nowMs)
      }
      for (const task of Array.isArray(changes.tasks) ? changes.tasks : []) {
        this.upsertTask(task, nowMs)
      }
      this.dedupeRepeatOpenTasks(nowMs)
      for (const note of Array.isArray(changes.notes) ? changes.notes : []) {
        this.upsertNote(note, nowMs)
      }
      for (const item of Array.isArray(changes.anime) ? changes.anime : []) {
        this.upsertAnime(item, nowMs)
      }
      for (const setting of Array.isArray(changes.settings) ? changes.settings : []) {
        this.upsertSetting(setting, nowMs)
      }

      const outTasks = this.db
        .prepare('SELECT * FROM tasks WHERE server_seq > ? ORDER BY server_seq ASC')
        .all(incomingCursor)
        .map(mapTask)
      const outNotes = this.db
        .prepare('SELECT * FROM notes WHERE server_seq > ? ORDER BY server_seq ASC')
        .all(incomingCursor)
        .map(mapNote)
      const outAnime = this.db
        .prepare('SELECT * FROM anime_subscriptions WHERE server_seq > ? ORDER BY server_seq ASC')
        .all(incomingCursor)
        .map(mapAnime)
      const outTombstones = this.db
        .prepare('SELECT entity_type, entity_id, deleted_at FROM tombstones WHERE server_seq > ? ORDER BY server_seq ASC')
        .all(incomingCursor)
        .map((r) => ({
          entityType: String(r.entity_type),
          entityId: String(r.entity_id),
          deletedAt: Number(r.deleted_at)
        }))
      const outSettings = this.db
        .prepare('SELECT key, value, updated_at FROM settings WHERE server_seq > ? ORDER BY server_seq ASC')
        .all(incomingCursor)
        .map((r) => ({
          key: String(r.key),
          value: String(r.value),
          updatedAt: Number(r.updated_at)
        }))

      return {
        serverTime: nowMs,
        cursor: this.getCurrentSeq(),
        changes: {
          tasks: outTasks,
          notes: outNotes,
          anime: outAnime,
          tombstones: outTombstones,
          settings: outSettings
        }
      }
    })
  }

  /**
   * 供 Android 通知栏 / 桌面小组件后台 BroadcastReceiver 直接提交的快捷操作。
   */
  applyQuickAction(actionPayload, nowMs = Date.now()) {
    const action = actionPayload?.action
    if (action === 'complete_task') {
      const taskId = String(actionPayload?.taskId || '').trim()
      if (!taskId) return { ok: false, error: 'missing taskId' }
      return this.db.runTransaction(() => {
        const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
        if (!row) return { ok: false, error: 'task not found' }
        const task = mapTask(row)
        if (task.status !== 'done') {
          const seq = this.nextSeq()
          this.db
            .prepare("UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ?, server_seq = ? WHERE id = ?")
            .run(nowMs, nowMs, seq, taskId)
          const nextDate = getNextRepeatWorkDate(task.workDate, task.repeatRule)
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
              .get(nextDate, task.title, task.startTime, task.repeatRule)
            if (!dup) {
              this.upsertTask({
                id: `t-${randomUUID()}`,
                title: task.title,
                kind: task.kind,
                workDate: nextDate,
                startTime: task.startTime,
                endTime: task.endTime,
                repeatRule: task.repeatRule,
                urgent: task.urgent,
                imagePath: task.imagePath,
                status: 'open',
                sourceNoteId: null,
                createdAt: nowMs,
                updatedAt: nowMs,
                completedAt: null
              })
            }
          }
        }
        return { ok: true, cursor: this.getCurrentSeq() }
      })
    }

    if (action === 'mute_allday') {
      const workDate = String(actionPayload?.workDate || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return { ok: false, error: 'invalid workDate' }
      const boundaryRow = this.db.prepare("SELECT value FROM settings WHERE key = 'dayBoundaryHour'").get()
      const parsedBh = boundaryRow && boundaryRow.value !== '' ? Number(boundaryRow.value) : 4
      const boundaryHour = Number.isFinite(parsedBh) && parsedBh >= 0 && parsedBh <= 6 ? Math.round(parsedBh) : 4
      const mutedUntil = getNextWorkDayStartTimestamp(workDate, boundaryHour)
      const seq = this.nextSeq()
      this.db
        .prepare(`
          INSERT INTO all_day_mutes (work_date, muted_until, updated_at, server_seq)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(work_date) DO UPDATE SET
            muted_until = excluded.muted_until,
            updated_at = excluded.updated_at,
            server_seq = excluded.server_seq
        `)
        .run(workDate, mutedUntil, nowMs, seq)
      this.db
        .prepare(`
          INSERT INTO settings (key, value, updated_at, server_seq)
          VALUES ('allDayMutedWorkDate', ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at,
            server_seq = excluded.server_seq
        `)
        .run(workDate, nowMs, seq)
      return { ok: true, cursor: this.getCurrentSeq(), mutedUntil }
    }

    return { ok: false, error: 'unsupported action' }
  }
}
