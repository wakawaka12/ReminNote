import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDailyBackup } from '../backup'
import { ReminNoteDb } from '../db'
import { resolveDataPaths, type DataPaths } from '../paths'
import { exportNoteToMarkdown, saveAttachmentPng } from '../storage'

describe('ReminNoteDb & Markdown archive', () => {
  let tempRoot: string
  let paths: DataPaths
  let db: ReminNoteDb

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'reminnote-m1-'))
    paths = resolveDataPaths(tempRoot)
    db = new ReminNoteDb(paths.dbPath)
  })

  afterEach(() => {
    db.close()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('创建 5 张核心表并启用 WAL 模式', () => {
    const tables = db.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[]
    expect(tables.map((t) => t.name)).toEqual([
      'anime_subscriptions',
      'notes',
      'pet_profile',
      'reminder_state',
      'settings',
      'sync_tombstones',
      'tasks'
    ])

    const journal = db.db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }
    expect(journal.journal_mode.toLowerCase()).toBe('wal')
  })

  it('支持桌宠轻养成 pet_profile 持久化与零负值保护', () => {
    const init = db.getPetProfile()
    expect(init.snacks).toBe(3)
    expect(init.affectionLevel).toBe(1)

    const d1 = db.recordPetCompanionDay('2026-12-28')
    expect(d1.companionDays).toBe(1)
    expect(db.recordPetCompanionDay('2026-12-28').companionDays).toBe(1)
    expect(db.recordPetCompanionDay('2026-12-29').companionDays).toBe(2)

    expect(db.grantPetSnacks(2, 5).snacks).toBe(5)
    for (let i = 0; i < 5; i++) {
      expect(db.consumePetSnackAndFeed().fed).toBe(true)
    }
    const empty = db.consumePetSnackAndFeed()
    expect(empty.fed).toBe(false)
    expect(empty.profile.snacks).toBe(0)
    expect(empty.profile.totalFed).toBe(5)
    expect(empty.profile.affectionXp).toBe(35)
    expect(db.recordPetInteraction(1).totalPets).toBe(1)
  })

  it('首次 seed 幂等且不注入硬编码演示数据', () => {
    const now = new Date('2026-12-27T14:00:00').getTime()
    db.seedIfFirstRun('2026-12-27', 'C:\\Program Files\\Kazumi\\kazumi.exe', now)
    db.seedIfFirstRun('2026-12-27', 'C:\\Program Files\\Kazumi\\kazumi.exe', now + 1000)

    expect(db.getSettings()['initialized']).toBe('1')
    expect(db.getSettings()['kazumiPath']).toBe('C:\\Program Files\\Kazumi\\kazumi.exe')
    expect(db.listAnime()).toHaveLength(0)
    expect(db.listTasksByBuckets('2026-12-27').todayTasks).toHaveLength(0)
    expect(db.listActiveNotes()).toHaveLength(0)
  })

  it('支持任务 CRUD、软删撤销与昨日未完一键顺延', () => {
    const overdue = db.createTask({
      title: '昨日遗留事项',
      kind: 'anytime',
      workDate: '2026-12-26'
    })
    const created = db.createTask({
      title: '写周报',
      kind: 'time',
      workDate: '2026-12-27',
      startTime: '20:00'
    })

    expect(db.listTasksByBuckets('2026-12-27').overdueTasks).toHaveLength(1)
    const deferred = db.deferAllOverdueToDate('2026-12-27')
    expect(deferred.count).toBe(1)
    expect(db.listTasksByBuckets('2026-12-27').overdueTasks).toHaveLength(0)
    expect(db.getTaskById(overdue.id)?.workDate).toBe('2026-12-27')

    // 支持批量顺延 5 秒撤销回滚
    db.restoreTaskWorkDates(deferred.entries)
    expect(db.getTaskById(overdue.id)?.workDate).toBe('2026-12-26')

    expect(db.toggleTask(created.id)?.task.status).toBe('done')
    expect(db.softDeleteTask(created.id)).toBe(true)
    expect(db.getTaskById(created.id)?.status).toBe('dismissed')
    expect(db.restoreTask(created.id)).toBe(true)
    expect(db.getTaskById(created.id)?.status).toBe('open')
  })

  it('支持重复任务自动滚动、防重复生成、reminder_state 持久化与完整撤销回滚', () => {
    const now = new Date('2026-12-25T09:00:00').getTime()
    const recurring = db.createTask(
      {
        title: '晨会同步',
        kind: 'time',
        workDate: '2026-12-25', // 周五
        startTime: '09:30',
        repeatRule: 'weekday'
      },
      now
    )

    // reminder_state 触发与 Snooze
    db.markReminderFired('task', recurring.id, now)
    expect(db.listReminderStates('task').get(recurring.id)?.fireCount).toBe(1)
    db.snoozeReminder('task', recurring.id, now + 900_000)
    expect(db.listReminderStates('task').get(recurring.id)?.snoozedUntil).toBe(now + 900_000)

    // 勾选完成 -> 清除提醒状态 + 自动生成下周一 2026-12-28 任务
    const completed = db.toggleTask(recurring.id, now + 1000)
    expect(completed?.task.status).toBe('done')
    expect(completed?.spawnedTask?.workDate).toBe('2026-12-28')
    expect(db.listReminderStates('task').has(recurring.id)).toBe(false)

    // 撤销完成 -> 恢复原任务并将自动生成的下期任务软删除（用于跨端同步）
    const spawnedId = completed?.spawnedTask?.id ?? null
    expect(db.uncompleteTask(recurring.id, spawnedId, now + 2000)).toBe(true)
    expect(db.getTaskById(recurring.id)?.status).toBe('open')
    expect(spawnedId ? db.getTaskById(spawnedId)?.status : null).toBe('dismissed')

    // 再次完成再恢复再完成：防重复生成
    const again = db.toggleTask(recurring.id, now + 3000)
    expect(again?.spawnedTask?.workDate).toBe('2026-12-28')
    db.uncompleteTask(recurring.id, null, now + 4000)
    const noDup = db.toggleTask(recurring.id, now + 5000)
    expect(noDup?.spawnedTask).toBeNull()

    // 闪念转计划撤销回滚
    const note = db.createNote({ content: '下周复盘' }, now)
    const task = db.createTask({ title: note.content, kind: 'anytime', workDate: '2026-12-27', sourceNoteId: note.id }, now)
    db.markNotePromoted(note.id, task.id, now)
    db.unpromoteNote(note.id, task.id, now + 1000)
    expect(db.getNoteById(note.id)?.status).toBe('active')
    expect(db.getTaskById(task.id)?.status).toBe('dismissed')
  })

  it('支持闪念转计划，以及带 PNG 附件的闪念归档为 Markdown', () => {
    const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
    const imgName = saveAttachmentPng(paths.attachmentsDir, fakePng)
    expect(existsSync(join(paths.attachmentsDir, imgName))).toBe(true)

    const noteToPromote = db.createNote({ content: '整理周末看番清单' })
    const task = db.createTask({
      title: noteToPromote.content,
      kind: 'anytime',
      workDate: '2026-12-27',
      sourceNoteId: noteToPromote.id
    })
    db.markNotePromoted(noteToPromote.id, task.id)
    expect(db.getNoteById(noteToPromote.id)?.status).toBe('promoted')
    expect(db.getNoteById(noteToPromote.id)?.promotedTaskId).toBe(task.id)

    const noteToArchive = db.createNote({
      content: '灵感附图测试',
      url: 'https://example.com',
      imagePath: imgName,
      createdAt: new Date('2026-12-24T12:00:00').getTime()
    })
    const mdName = exportNoteToMarkdown(noteToArchive, paths)
    db.markNoteArchived(noteToArchive.id, mdName)

    const mdPath = join(paths.notesDir, mdName)
    const assetCopyPath = join(paths.notesAssetsDir, imgName)
    expect(existsSync(mdPath)).toBe(true)
    expect(existsSync(assetCopyPath)).toBe(true)

    const content = readFileSync(mdPath, 'utf8')
    expect(content).toContain(`url: "https://example.com"`)
    expect(content).toContain(`![灵感附图](./assets/${imgName})`)
    expect(db.listArchivedNotes()).toHaveLength(1)
  })

  it('支持追番 Bangumi upsert 保留本地偏移、取消订阅撤销与每日备份轮转保留 14 份', () => {
    const added = db.upsertAnimeFromBangumi({
      bgmSubjectId: 400602,
      title: '葬送的芙莉莲',
      posterUrl: 'https://lain.bgm.tv/pic/cover/l/demo.jpg',
      weekday: 5,
      airTime: '23:00',
      subOffsetMin: 45,
      currentEp: 10,
      watchedEp: 8,
      totalEp: 28
    })
    db.updateAnimeSchedule(added.id, { airTime: '23:30', subOffsetMin: 90 })

    // 再次同步不应覆盖用户自定义播出时间与熟肉偏移，且本地已看不会倒退
    const synced = db.upsertAnimeFromBangumi({
      bgmSubjectId: 400602,
      title: '葬送的芙莉莲',
      weekday: 5,
      airTime: '23:00',
      subOffsetMin: 30,
      currentEp: 11,
      watchedEp: 7,
      totalEp: 28
    })
    expect(synced.airTime).toBe('23:30')
    expect(synced.subOffsetMin).toBe(90)
    expect(synced.currentEp).toBe(11)
    expect(synced.watchedEp).toBe(8)

    // 取消订阅与 5 秒撤销恢复
    const removed = db.deleteAnime(added.id)
    expect(removed?.id).toBe(added.id)
    expect(db.getAnimeById(added.id)).toBeNull()
    db.restoreAnime(removed!)
    expect(db.getAnimeById(added.id)?.subOffsetMin).toBe(90)

    // 连续生成 16 份每日备份 -> 自动轮转严格保留最近 14 份，且备份库可正常查询
    for (let day = 1; day <= 16; day++) {
      const date = new Date(`2026-12-${String(day).padStart(2, '0')}T10:00:00`)
      runDailyBackup(db, paths.backupsDir, date, 14, false)
    }
    const info = runDailyBackup(db, paths.backupsDir, new Date('2026-12-16T12:00:00'), 14, true)
    expect(info.count).toBe(14)
    expect(info.lastBackupFile).toBe('reminnote-2026-12-16.sqlite')

    const backupDb = new DatabaseSync(join(paths.backupsDir, info.lastBackupFile!))
    const row = backupDb.prepare('SELECT title FROM anime_subscriptions WHERE id = ?').get(added.id) as {
      title: string
    }
    expect(row.title).toBe('葬送的芙莉莲')
    backupDb.close()
  })

  it('无损迁移旧库缺失的 mode 列，并支持连载/老番模式切换与同步更新', () => {
    const legacyDbPath = join(tempRoot, 'legacy.sqlite')
    const raw = new DatabaseSync(legacyDbPath)
    raw.exec(`
      CREATE TABLE anime_subscriptions (
        id TEXT PRIMARY KEY,
        bgm_subject_id INTEGER,
        title TEXT NOT NULL,
        poster_key TEXT NOT NULL DEFAULT 'frieren',
        poster_url TEXT,
        weekday INTEGER NOT NULL DEFAULT 5,
        air_time TEXT NOT NULL DEFAULT '23:00',
        sub_offset_min INTEGER NOT NULL DEFAULT 60,
        current_ep INTEGER NOT NULL DEFAULT 1,
        watched_ep INTEGER NOT NULL DEFAULT 0,
        total_ep INTEGER NOT NULL DEFAULT 12,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO anime_subscriptions VALUES ('bgm-123', 123, '点兔', 'frieren', NULL, 6, '23:00', 60, 12, 0, 12, 0);
    `)
    raw.close()

    const migrated = new ReminNoteDb(legacyDbPath)
    expect(migrated.getAnimeById('bgm-123')?.mode).toBe('airing')
    migrated.upsertAnimeFromBangumi({
      bgmSubjectId: 123,
      title: '点兔',
      mode: 'backlog',
      updateMode: true,
      weekday: 6,
      totalEp: 12
    })
    expect(migrated.getAnimeById('bgm-123')?.mode).toBe('backlog')
    migrated.updateAnimeSchedule('bgm-123', { mode: 'airing' })
    expect(migrated.getAnimeById('bgm-123')?.mode).toBe('airing')
    expect(migrated.getAnimeById('bgm-123')?.collectionStatus).toBe('watching')
    expect(migrated.getAnimeById('bgm-123')?.airDate).toBe('')

    // 事务批量写入 4 类收藏 + 状态切换（completed 自动补齐已看集数）
    migrated.upsertAnimeBatch([
      {
        bgmSubjectId: 201,
        title: '想看的新番',
        collectionStatus: 'wish',
        updateStatus: true,
        mode: 'airing',
        airDate: '2027-01-10',
        weekday: 0,
        totalEp: 12
      },
      {
        bgmSubjectId: 202,
        title: '搁置的番',
        collectionStatus: 'on_hold',
        updateStatus: true,
        mode: 'backlog',
        weekday: 3,
        watchedEp: 3,
        totalEp: 12
      },
      {
        bgmSubjectId: 203,
        title: '看过的番',
        collectionStatus: 'completed',
        updateStatus: true,
        mode: 'backlog',
        weekday: 5,
        watchedEp: 2,
        totalEp: 24
      }
    ])
    expect(migrated.getAnimeById('bgm-201')?.collectionStatus).toBe('wish')
    expect(migrated.getAnimeById('bgm-201')?.airDate).toBe('2027-01-10')
    expect(migrated.getAnimeById('bgm-203')?.watchedEp).toBe(24)

    migrated.updateAnimeCollectionStatus('bgm-202', 'completed')
    expect(migrated.getAnimeById('bgm-202')?.collectionStatus).toBe('completed')
    expect(migrated.getAnimeById('bgm-202')?.watchedEp).toBe(12)
    migrated.close()
  })

  it('updateScheduleIfDefault 仅自动升级默认 23:00，不覆盖用户自定义播出时间', () => {
    const autoItem = db.upsertAnimeFromBangumi({
      bgmSubjectId: 571784,
      title: '测试默认时间番',
      weekday: 4,
      airTime: '23:00',
      totalEp: 12
    })
    const upgraded = db.upsertAnimeFromBangumi({
      bgmSubjectId: 571784,
      title: '测试默认时间番',
      weekday: 5,
      airTime: '22:56',
      updateScheduleIfDefault: true,
      totalEp: 12
    })
    expect(upgraded.id).toBe(autoItem.id)
    expect(upgraded.weekday).toBe(5)
    expect(upgraded.airTime).toBe('22:56')

    // 用户手动改为 22:15 后再次同步不应被覆盖
    db.updateAnimeSchedule(autoItem.id, { weekday: 6, airTime: '22:15' })
    const kept = db.upsertAnimeFromBangumi({
      bgmSubjectId: 571784,
      title: '测试默认时间番',
      weekday: 5,
      airTime: '22:56',
      updateScheduleIfDefault: true,
      totalEp: 12
    })
    expect(kept.weekday).toBe(6)
    expect(kept.airTime).toBe('22:15')
  })

  it('listTasksForDate、listTaskDateCounts 与 tasksRevision 支持按日浏览过去/今日/未来计划', () => {
    const rev0 = db.getTasksRevision()

    const pastOpenTimed = db.createTask({
      title: '历史未完定时',
      kind: 'time',
      workDate: '2026-12-25',
      startTime: '15:00'
    })
    const pastDone = db.createTask({
      title: '历史已完成定时',
      kind: 'time',
      workDate: '2026-12-25',
      startTime: '09:00'
    })
    const pastOpenAnytime = db.createTask({
      title: '历史未完全天',
      kind: 'anytime',
      workDate: '2026-12-25'
    })
    const pastDismissed = db.createTask({
      title: '历史已删除',
      kind: 'anytime',
      workDate: '2026-12-25'
    })
    const todayOpen = db.createTask({
      title: '今日待办',
      kind: 'anytime',
      workDate: '2026-12-28'
    })
    const futureOpen = db.createTask({
      title: '未来计划',
      kind: 'time',
      workDate: '2027-01-04',
      startTime: '10:00'
    })

    const revAfterCreate = db.getTasksRevision()
    expect(revAfterCreate).toBe(rev0 + 6)

    db.toggleTask(pastDone.id)
    expect(db.getTasksRevision()).toBe(revAfterCreate + 1)

    db.softDeleteTask(pastDismissed.id)
    expect(db.getTasksRevision()).toBe(revAfterCreate + 2)

    // 过去日期同时包含 open 与 done，排除 dismissed；未完成排在已完成前、定时排在全天前
    const dec25 = db.listTasksForDate('2026-12-25')
    expect(dec25.map((t) => t.id)).toEqual([pastOpenTimed.id, pastOpenAnytime.id, pastDone.id])

    // 各日计数准确（oneOffOpen 仅统计非重复待办）
    expect(db.listTaskDateCounts()).toEqual({
      '2026-12-25': { open: 2, done: 1, oneOffOpen: 2 },
      '2026-12-28': { open: 1, done: 0, oneOffOpen: 1 },
      '2027-01-04': { open: 1, done: 0, oneOffOpen: 1 }
    })

    // 顺延过去未完到今天也会递增 revision
    const revBeforeDefer = db.getTasksRevision()
    expect(db.deferTaskToDate(pastOpenTimed.id, '2026-12-28')).toBe(true)
    expect(db.getTasksRevision()).toBe(revBeforeDefer + 1)
    expect(db.listTaskDateCounts()['2026-12-25']).toEqual({ open: 1, done: 1, oneOffOpen: 1 })
    expect(db.listTaskDateCounts()['2026-12-28']).toEqual({ open: 2, done: 0, oneOffOpen: 2 })

    // 重复任务计入 open 但不计入 oneOffOpen
    db.createTask({
      title: '每日习惯',
      kind: 'time',
      workDate: '2027-01-05',
      startTime: '09:00',
      repeatRule: 'daily'
    })
    expect(db.listTaskDateCounts()['2027-01-05']).toEqual({ open: 1, done: 0, oneOffOpen: 0 })

    // 未来日期也正常返回
    expect(db.listTasksForDate('2027-01-04').map((t) => t.id)).toEqual([futureOpen.id])
    expect(db.listTasksForDate('2026-12-28').map((t) => t.id)).toContain(todayOpen.id)
  })

  it('anime pinned 支持持久化、重新同步不丢失、非 watching 自动取消与 restoreAnime 保留', () => {
    const item = db.upsertAnimeFromBangumi({
      bgmSubjectId: 8801,
      title: '置顶测试番',
      weekday: 5,
      airTime: '22:00',
      totalEp: 12
    })
    expect(item.pinned).toBe(false)

    const pinned = db.updateAnimeSchedule(item.id, { pinned: true })
    expect(pinned?.pinned).toBe(true)

    // 排序时置顶条目排在最前
    db.upsertAnimeFromBangumi({
      bgmSubjectId: 8802,
      title: '周一普通番',
      weekday: 1,
      airTime: '20:00',
      totalEp: 12
    })
    expect(db.listAnime()[0].id).toBe(item.id)

    // Bangumi 重新同步不应覆盖 pinned
    const resynced = db.upsertAnimeFromBangumi({
      bgmSubjectId: 8801,
      title: '置顶测试番（更新标题）',
      weekday: 5,
      airTime: '22:30',
      totalEp: 12
    })
    expect(resynced.pinned).toBe(true)

    // deleteAnime + restoreAnime 保留 pinned
    const removed = db.deleteAnime(item.id)!
    expect(removed.pinned).toBe(true)
    db.restoreAnime(removed)
    expect(db.getAnimeById(item.id)?.pinned).toBe(true)

    // 切换为 completed 自动取消置顶
    const completed = db.updateAnimeCollectionStatus(item.id, 'completed')
    expect(completed?.pinned).toBe(false)
  })

  it('anime score 与 userRate 持久化并在部分更新与撤销恢复时保留', () => {
    const created = db.upsertAnimeFromBangumi({
      bgmSubjectId: 9901,
      title: '评分测试番',
      weekday: 2,
      totalEp: 12,
      score: 8.7,
      rank: 43,
      userRate: 9
    })
    expect(created.score).toBe(8.7)
    expect(created.rank).toBe(43)
    expect(created.userRate).toBe(9)

    // 未传入 score/rank/userRate 时保留原值
    const updated = db.upsertAnimeFromBangumi({
      bgmSubjectId: 9901,
      title: '评分测试番（改名）',
      weekday: 2,
      totalEp: 12
    })
    expect(updated.score).toBe(8.7)
    expect(updated.rank).toBe(43)
    expect(updated.userRate).toBe(9)

    // 删除后 restoreAnime 保留评分与排名
    const removed = db.deleteAnime(created.id)!
    db.restoreAnime(removed)
    expect(db.getAnimeById(created.id)?.score).toBe(8.7)
    expect(db.getAnimeById(created.id)?.rank).toBe(43)
    expect(db.getAnimeById(created.id)?.userRate).toBe(9)
  })

  it('支持任务紧急标记、切换、重复任务继承及旧库无损迁移', () => {
    const now = new Date('2026-12-29T10:00:00').getTime()
    const urgentTask = db.createTask(
      {
        title: '吃药',
        kind: 'time',
        workDate: '2026-12-29',
        startTime: '20:00',
        repeatRule: 'daily',
        urgent: true
      },
      now
    )
    expect(urgentTask.urgent).toBe(true)

    const toggledOff = db.toggleTaskUrgent(urgentTask.id, now + 1000)
    expect(toggledOff?.urgent).toBe(false)
    const toggledOn = db.toggleTaskUrgent(urgentTask.id, now + 2000)
    expect(toggledOn?.urgent).toBe(true)

    // 重复紧急任务完成后，次日生成的任务自动继承 urgent=true
    const res = db.toggleTask(urgentTask.id, now + 3000)
    expect(res?.spawnedTask?.urgent).toBe(true)

    // 模拟缺失 urgent 列的旧版 tasks 表无损迁移
    const legacyPath = join(tempRoot, 'legacy-tasks.sqlite')
    const raw = new DatabaseSync(legacyPath)
    raw.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'anytime',
        work_date TEXT NOT NULL,
        start_time TEXT,
        end_time TEXT,
        repeat_rule TEXT NOT NULL DEFAULT 'none',
        status TEXT NOT NULL DEFAULT 'open',
        source_note_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      INSERT INTO tasks (id, title, kind, work_date, repeat_rule, status, created_at, updated_at)
      VALUES ('t-old', '旧计划', 'anytime', '2026-12-29', 'none', 'open', 1, 1);
    `)
    raw.close()

    const migrated = new ReminNoteDb(legacyPath)
    expect(migrated.getTaskById('t-old')?.urgent).toBe(false)
    expect(migrated.getTaskById('t-old')?.imagePath).toBeNull()
    expect(migrated.toggleTaskUrgent('t-old')?.urgent).toBe(true)
    migrated.close()
  })

  it('支持任务图片写入、重复继承及原地编辑与提醒状态清理', () => {
    const now = new Date('2027-01-02T10:00:00').getTime()
    const created = db.createTask(
      {
        title: '核对发票',
        kind: 'time',
        workDate: '2027-01-02',
        startTime: '14:00',
        repeatRule: 'daily',
        urgent: false,
        imagePath: 'invoice-1.png'
      },
      now
    )
    expect(created.imagePath).toBe('invoice-1.png')

    // 模拟已触发提醒状态
    db.markReminderFired('task', created.id, now + 100)
    expect(db.listReminderStates('task').has(created.id)).toBe(true)

    // 仅修改标题与图片不应误清 reminder_state
    const renamed = db.updateTask(
      {
        id: created.id,
        title: '核对报销发票',
        kind: 'time',
        workDate: '2027-01-02',
        startTime: '14:00',
        endTime: null,
        repeatRule: 'daily',
        urgent: true,
        imagePath: 'invoice-2.png'
      },
      now + 200
    )
    expect(renamed?.title).toBe('核对报销发票')
    expect(renamed?.urgent).toBe(true)
    expect(renamed?.imagePath).toBe('invoice-2.png')
    expect(db.listReminderStates('task').has(created.id)).toBe(true)

    // 修改时间/日期后自动清空 reminder_state，使新时间可再次提醒
    const rescheduled = db.updateTask(
      {
        id: created.id,
        title: '核对报销发票',
        kind: 'range',
        workDate: '2027-01-03',
        startTime: '15:00',
        endTime: '16:00',
        repeatRule: 'daily',
        urgent: true,
        imagePath: 'invoice-2.png'
      },
      now + 300
    )
    expect(rescheduled?.kind).toBe('range')
    expect(rescheduled?.workDate).toBe('2027-01-03')
    expect(rescheduled?.startTime).toBe('15:00')
    expect(rescheduled?.endTime).toBe('16:00')
    expect(db.listReminderStates('task').has(created.id)).toBe(false)

    // 重复任务完成时下期实例继承 imagePath
    const toggled = db.toggleTask(created.id, now + 400)
    expect(toggled?.spawnedTask?.imagePath).toBe('invoice-2.png')
  })

  it('ensureRollingRepeatTasks 幂等生成一周滚动任务且不复活已完成系列', () => {
    const now = new Date('2027-01-02T12:00:00').getTime()
    db.createTask(
      {
        title: '吃维生素',
        kind: 'time',
        workDate: '2027-01-03',
        startTime: '12:30',
        repeatRule: 'daily'
      },
      now
    )
    const stopped = db.createTask(
      {
        title: '旧钙片',
        kind: 'time',
        workDate: '2027-01-02',
        startTime: '14:00',
        repeatRule: 'daily'
      },
      now
    )
    db.toggleTask(stopped.id, now + 100)
    // 删掉刚自动滚出的明天实例，模拟彻底停用该历史系列
    const allBefore = db.listTasksForDate('2027-01-03')
    for (const t of allBefore) {
      if (t.title === '旧钙片' && t.status === 'open') db.softDeleteTask(t.id, now + 200)
    }

    const first = db.ensureRollingRepeatTasks('2027-01-02', 7, now + 300)
    expect(first.map((t) => t.workDate)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09'
    ])
    expect(db.ensureRollingRepeatTasks('2027-01-02', 7, now + 400)).toEqual([])
    expect(db.listTasksForDate('2027-01-04').some((t) => t.title === '旧钙片')).toBe(false)
  })

  it('applyRemoteSyncBundle 按 bgmSubjectId 去重合并不同 id 的番剧记录', () => {
    const now = 1700000000000
    db.upsertAnimeFromBangumi({
      bgmSubjectId: 400602,
      title: '葬送的芙莉莲',
      weekday: 5,
      airTime: '23:00',
      subOffsetMin: 60,
      currentEp: 10,
      watchedEp: 5,
      totalEp: 28
    })

    db.applyRemoteSyncBundle({
      tasks: [],
      notes: [],
      anime: [
        {
          id: 'remote-frieren',
          bgmSubjectId: 400602,
          title: '葬送的芙莉莲（同步）',
          posterKey: 'frieren',
          posterUrl: null,
          mode: 'airing',
          collectionStatus: 'watching',
          airDate: '2023-09-29',
          weekday: 5,
          airTime: '23:00',
          subOffsetMin: 60,
          currentEp: 12,
          watchedEp: 8,
          totalEp: 28,
          score: 8.9,
          rank: 15,
          userRate: null,
          pinned: false,
          updatedAt: Date.now() + 5000
        }
      ],
      tombstones: [],
      settings: []
    })

    const list = db.listAnime()
    const matches = list.filter((a) => a.bgmSubjectId === 400602)
    expect(matches).toHaveLength(1)
    expect(matches[0].watchedEp).toBe(8)
    expect(matches[0].currentEp).toBe(12)
  })
})
