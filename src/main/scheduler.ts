import { evaluateDueAnime } from '../shared/anime'
import { formatTaskTimeLabel, getWorkDate, shiftWorkDate } from '../shared/date'
import {
  evaluateAllDayReminders,
  evaluateDueTasks,
  getNextWorkDayStartTimestamp,
  isWithinQuietHours
} from '../shared/scheduler'
import type { AlertItem, AllDayReminderInterval, AnimeItem, TaskItem } from '../shared/types'
import type { ReminNoteDb } from './db'

export type SchedulerConfig = {
  dayBoundaryHour: number
  quietEnabled: boolean
  quietStart: string
  quietEnd: string
  allDayReminderIntervalHours?: AllDayReminderInterval
  allDayEvePreviewEnabled?: boolean
}

export type ReminderSchedulerOptions = {
  getConfig: () => SchedulerConfig
  getDb: () => ReminNoteDb | null
  onDeliverAlert: (item: AlertItem) => void
  onWorkDateChanged: (nextWorkDate: string) => void
  onQuietStateChanged: (inQuiet: boolean) => void
}

/**
 * 进程内轻量提醒调度器：
 * - 每 15 秒扫描一次定时任务与贪睡（Snooze）队列
 * - 启动与系统休眠唤醒（powerMonitor resume）后 3 秒执行补弹汇总
 * - 跨熬夜换日边界与免打扰切换时通知主进程刷新状态
 */
export class ReminderScheduler {
  private intervalTimer: NodeJS.Timeout | null = null
  private catchUpTimer: NodeJS.Timeout | null = null
  private lastWorkDate: string | null = null
  private lastInQuiet: boolean | null = null

  constructor(private readonly options: ReminderSchedulerOptions) {}

  start(): void {
    this.stop()
    const now = new Date()
    const cfg = this.options.getConfig()
    this.lastWorkDate = getWorkDate(now, cfg.dayBoundaryHour)
    this.lastInQuiet = isWithinQuietHours(now, cfg.quietEnabled, cfg.quietStart, cfg.quietEnd)

    this.intervalTimer = setInterval(() => this.tick(), 15_000)
    this.scheduleCatchUp(3_000)
  }

  onSystemResume(): void {
    this.scheduleCatchUp(3_000)
  }

  stop(): void {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer)
      this.intervalTimer = null
    }
    if (this.catchUpTimer) {
      clearTimeout(this.catchUpTimer)
      this.catchUpTimer = null
    }
  }

  private scheduleCatchUp(delayMs: number): void {
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer)
    this.catchUpTimer = setTimeout(() => {
      this.catchUpTimer = null
      this.tick()
    }, delayMs)
  }

  private toTaskAlert(task: TaskItem, boundaryHour: number, nowMs: number): AlertItem {
    const timeLabel = formatTaskTimeLabel(task.kind, task.startTime, task.endTime, boundaryHour)
    return {
      id: `task-${task.id}-${nowMs}`,
      kind: 'task',
      taskId: task.id,
      urgent: task.urgent,
      title: task.title,
      sub: task.urgent
        ? `${timeLabel} 紧急到点 · 已穿透免打扰/全屏/静音`
        : `${timeLabel} 到点提醒 · 悬停气泡直接完成或推迟`,
      createdAt: nowMs
    }
  }

  private toAnimeAlert(anime: AnimeItem, nowMs: number): AlertItem {
    return {
      id: `anime-${anime.id}-${nowMs}`,
      kind: 'anime',
      animeId: anime.id,
      poster: anime.posterKey,
      posterUrl: anime.posterUrl,
      title: anime.title,
      sub: `第 ${anime.currentEp} 集熟肉约已就绪 · 点击在 Kazumi 观看`,
      createdAt: nowMs
    }
  }

  tick(now: Date = new Date()): void {
    const db = this.options.getDb()
    if (!db) return
    const cfg = this.options.getConfig()
    const nowMs = now.getTime()

    const workDate = getWorkDate(now, cfg.dayBoundaryHour)
    if (this.lastWorkDate !== null && workDate !== this.lastWorkDate) {
      this.lastWorkDate = workDate
      this.options.onWorkDateChanged(workDate)
    } else {
      this.lastWorkDate = workDate
    }

    const inQuiet = isWithinQuietHours(now, cfg.quietEnabled, cfg.quietStart, cfg.quietEnd)
    if (this.lastInQuiet !== null && inQuiet !== this.lastInQuiet) {
      this.lastInQuiet = inQuiet
      this.options.onQuietStateChanged(inQuiet)
    } else {
      this.lastInQuiet = inQuiet
    }

    const tasks = db.listOpenTimedTasks()
    const states = db.listReminderStates('task')
    const { normalDue, missedDue } = evaluateDueTasks(tasks, states, nowMs, cfg.dayBoundaryHour)

    for (const task of normalDue) {
      db.markReminderFired('task', task.id, nowMs)
      this.options.onDeliverAlert(this.toTaskAlert(task, cfg.dayBoundaryHour, nowMs))
    }

    if (missedDue.length > 0) {
      const urgentMissed = missedDue.filter((t) => t.urgent)
      const normalMissed = missedDue.filter((t) => !t.urgent)
      for (const task of missedDue) {
        db.markReminderFired('task', task.id, nowMs)
      }
      // 紧急提醒绝不并入汇总，逐条独立穿透投递
      for (const task of urgentMissed) {
        this.options.onDeliverAlert(this.toTaskAlert(task, cfg.dayBoundaryHour, nowMs))
      }
      if (normalMissed.length === 1) {
        this.options.onDeliverAlert(this.toTaskAlert(normalMissed[0], cfg.dayBoundaryHour, nowMs))
      } else if (normalMissed.length > 1) {
        const preview = normalMissed
          .slice(0, 2)
          .map((t) => t.title)
          .join('、')
        const suffix = normalMissed.length > 2 ? ` 等 ${normalMissed.length} 项` : ''
        this.options.onDeliverAlert({
          id: `summary-${nowMs}`,
          kind: 'task',
          isSummary: true,
          missedCount: normalMissed.length,
          title: `错过了 ${normalMissed.length} 项计划提醒`,
          sub: `${preview}${suffix}`,
          createdAt: nowMs
        })
      }
    }

    // M3：防剧透追番提醒（熟肉延迟偏移到达且有未看更新）
    const animeList = db.listAnime()
    const animeStates = db.listReminderStates('anime')
    const dueAnime = evaluateDueAnime(animeList, animeStates, now)
    for (const anime of dueAnime) {
      db.markReminderFired('anime', anime.id, nowMs)
      this.options.onDeliverAlert(this.toAnimeAlert(anime, nowMs))
    }

    // 全天计划兜底提醒（紧急全天独立穿透、普通全天+昨日未完合并、提前1天晚间轻预告）
    const allDayStates = db.listReminderStates('allday')
    const syncedMutedDate = db.getSettings()['allDayMutedWorkDate']
    if (syncedMutedDate === workDate) {
      const digestKey = `digest::${workDate}`
      const mutedUntil = getNextWorkDayStartTimestamp(workDate, cfg.dayBoundaryHour)
      const prev = allDayStates.get(digestKey)
      if (!prev || (prev.snoozedUntil ?? 0) < mutedUntil) {
        allDayStates.set(digestKey, {
          entityType: 'allday',
          entityId: digestKey,
          snoozedUntil: mutedUntil,
          lastFiredAt: prev?.lastFiredAt ?? null,
          fireCount: prev?.fireCount ?? 0
        })
      }
    }
    const tomorrowWorkDate = shiftWorkDate(workDate, 1)
    const allDayEmissions = evaluateAllDayReminders({
      todayWorkDate: workDate,
      tomorrowWorkDate,
      now,
      boundaryHour: cfg.dayBoundaryHour,
      intervalHours: cfg.allDayReminderIntervalHours ?? 3,
      evePreviewEnabled: cfg.allDayEvePreviewEnabled ?? true,
      todayAllDayTasks: db.listOpenAllDayTasksForDate(workDate),
      tomorrowAllDayTasks: db.listOpenAllDayTasksForDate(tomorrowWorkDate),
      overdueTasks: db.listOpenOverdueTasks(workDate),
      taskStates: states,
      allDayStates
    })
    for (const em of allDayEmissions) {
      db.markReminderFired(em.entityType, em.entityId, nowMs)
      this.options.onDeliverAlert(em.alert)
    }
  }
}
