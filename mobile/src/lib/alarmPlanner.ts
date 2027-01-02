import dayjs from 'dayjs'
import {
  computeSubReadySlot,
  getAnimeReadyWorkWeekday,
  getNextSubReadyTimestamp,
  selectTodayAiringAnime
} from '@shared/anime'
import { formatWorkDateLabel, getWorkDate, shiftWorkDate } from '@shared/date'
import { getTaskTriggerTimestamp, isWithinQuietHours } from '@shared/scheduler'
import type { AllDayReminderInterval, AnimeItem, TaskItem } from '@shared/types'
import type { NativeAlarmPayload, WidgetSnapshot } from './nativeBridge'

function stableHashId(key: string): number {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  // 严格限制在 100..199_999_999，确保 Android 通知按钮 id * 10 + 3 永不溢出 32 位 int
  return (Math.abs(hash) % 199_999_900) + 100
}

function deferPastQuietHours(
  triggerMs: number,
  quietEnabled: boolean,
  quietStart: string,
  quietEnd: string
): number {
  if (!isWithinQuietHours(new Date(triggerMs), quietEnabled, quietStart, quietEnd)) {
    return triggerMs
  }
  const m = /^(\d{2}):(\d{2})$/.exec(quietEnd.trim())
  if (!m) return triggerMs
  const endHour = Number(m[1])
  const endMin = Number(m[2])
  let endAt = dayjs(triggerMs).hour(endHour).minute(endMin).second(0).millisecond(0)
  if (endAt.valueOf() <= triggerMs) {
    endAt = endAt.add(1, 'day')
  }
  return endAt.valueOf()
}

export type AlarmPlanInput = {
  tasks: TaskItem[]
  anime?: AnimeItem[]
  now: Date
  dayBoundaryHour: number
  quietEnabled: boolean
  quietStart: string
  quietEnd: string
  allDayIntervalHours: AllDayReminderInterval
  allDayEvePreviewEnabled: boolean
  mutedWorkDate: string | null
}

/**
 * 复用 desktop 同一套熟肉延迟、熬夜换日与免打扰规则，为 Android AlarmManager 生成未来 7 天精确闹钟排期。
 */
export function buildUpcomingAlarms(input: AlarmPlanInput): NativeAlarmPayload[] {
  const {
    tasks,
    anime = [],
    now,
    dayBoundaryHour,
    quietEnabled,
    quietStart,
    quietEnd,
    allDayIntervalHours,
    allDayEvePreviewEnabled,
    mutedWorkDate
  } = input
  const nowMs = now.getTime()
  const horizonMs = nowMs + 7 * 24 * 3_600_000
  const todayWorkDate = getWorkDate(now, dayBoundaryHour)
  const tomorrowWorkDate = shiftWorkDate(todayWorkDate, 1)
  const alarms: NativeAlarmPayload[] = []

  // 0. 追番熟肉就绪提醒（核心能力：免打扰时段内自动顺延至结束时刻，不漏也不吵）
  for (const item of anime) {
    const rawTrigger = getNextSubReadyTimestamp(item, now)
    if (rawTrigger === null) continue
    const triggerMs = deferPastQuietHours(rawTrigger, quietEnabled, quietStart, quietEnd)
    if (triggerMs <= nowMs + 3_000 || triggerMs > horizonMs) continue
    const slot = computeSubReadySlot(item.weekday, item.airTime, item.subOffsetMin)
    alarms.push({
      id: stableHashId(`anime:${item.id}:${triggerMs}`),
      triggerAt: triggerMs,
      title: `新番更新：《${item.title}》`,
      body: `${slot.displayHint} · 赶在被剧透前去看`,
      channel: 'anime',
      urgent: false,
      taskId: null,
      allDayWorkDate: null,
      canComplete: false,
      canSnooze: true,
      canMuteToday: false
    })
  }

  // 1. 未来 7 天所有未完成的定时任务
  for (const task of tasks) {
    if (task.status !== 'open' || task.kind === 'anytime' || !task.startTime) continue
    const triggerMs = getTaskTriggerTimestamp(task, dayBoundaryHour)
    if (triggerMs === null || triggerMs <= nowMs + 3_000 || triggerMs > horizonMs) continue

    // 非紧急任务落在免打扰时段内时顺延到免打扰结束时刻，避免静默丢失
    const effectiveTriggerMs = task.urgent
      ? triggerMs
      : deferPastQuietHours(triggerMs, quietEnabled, quietStart, quietEnd)
    if (effectiveTriggerMs <= nowMs + 3_000 || effectiveTriggerMs > horizonMs) continue

    const timeLabel =
      task.kind === 'range' && task.endTime
        ? `${task.startTime}–${task.endTime}`
        : task.startTime
    alarms.push({
      id: stableHashId(`task:${task.id}:${effectiveTriggerMs}`),
      triggerAt: effectiveTriggerMs,
      title: task.urgent ? `【紧急】${task.title}` : task.title,
      body:
        effectiveTriggerMs > triggerMs
          ? `${timeLabel}（免打扰顺延）· ReminNote 日程提醒`
          : `${timeLabel} · ReminNote 日程提醒`,
      channel: task.urgent ? 'urgent' : 'timed',
      urgent: task.urgent,
      taskId: task.id,
      allDayWorkDate: null,
      canComplete: true,
      canSnooze: true,
      canMuteToday: false
    })
  }

  // 2. 今日紧急全天计划：独立穿透静默，按 (interval || 3)h 预排 3 次
  const todayAllDay = tasks.filter(
    (t) => t.status === 'open' && t.kind === 'anytime' && t.workDate === todayWorkDate
  )
  const urgentTodayAllDay = todayAllDay.filter((t) => t.urgent)
  const urgentStepHours = allDayIntervalHours > 0 ? allDayIntervalHours : 3
  const logicalDay = dayjs(todayWorkDate)
  for (const task of urgentTodayAllDay) {
    // 深夜（>= 22 点）避免 24/27/30 滚动到凌晨 00:00/03:00/06:00 连环轰炸；凌晨 < boundaryHour 锚定在 todayWorkDate
    const baseTime =
      now.getHours() >= 22
        ? dayjs(now).add(1, 'day').hour(9).minute(0).second(0).millisecond(0)
        : now.getHours() < dayBoundaryHour
          ? logicalDay.hour(9).minute(0).second(0).millisecond(0)
          : logicalDay.hour(Math.max(now.getHours() + 1, 9)).minute(0).second(0).millisecond(0)
    for (let i = 0; i < 3; i++) {
      const target = baseTime.add(i * urgentStepHours, 'hour').valueOf()
      if (target <= nowMs + 30_000 || target > horizonMs) continue
      alarms.push({
        id: stableHashId(`allday-urgent:${task.id}:${target}`),
        triggerAt: target,
        title: `【紧急全天】${task.title}`,
        body: `未完成将在 ${urgentStepHours}h 后再次提醒`,
        channel: 'urgent',
        urgent: true,
        taskId: task.id,
        allDayWorkDate: todayWorkDate,
        canComplete: true,
        canSnooze: true,
        canMuteToday: false
      })
    }
  }

  // 3. 普通今日全天 + 逾期兜底（未静默今日时按 intervalHours 排期）
  const normalTodayAllDay = todayAllDay.filter((t) => !t.urgent)
  const overdueOpen = tasks.filter((t) => t.status === 'open' && t.workDate < todayWorkDate)
  const totalNormalPending = normalTodayAllDay.length + overdueOpen.length
  if (allDayIntervalHours > 0 && totalNormalPending > 0 && mutedWorkDate !== todayWorkDate) {
    const baseHour = now.getHours() < dayBoundaryHour ? 9 : Math.max(now.getHours(), 9)
    for (let h = baseHour; h <= 22; h += allDayIntervalHours) {
      const target = logicalDay.hour(h).minute(0).second(0).millisecond(0).valueOf()
      if (target <= nowMs + 60_000) continue
      if (isWithinQuietHours(new Date(target), quietEnabled, quietStart, quietEnd)) continue

      if (normalTodayAllDay.length === 1 && overdueOpen.length === 0) {
        const single = normalTodayAllDay[0]
        alarms.push({
          id: stableHashId(`allday-single:${single.id}:${target}`),
          triggerAt: target,
          title: single.title,
          body: `今日全天计划 · 点「今日静默」可当日免扰`,
          channel: 'allday',
          urgent: false,
          taskId: single.id,
          allDayWorkDate: todayWorkDate,
          canComplete: true,
          canSnooze: false,
          canMuteToday: true
        })
      } else {
        const parts: string[] = []
        if (normalTodayAllDay.length > 0) parts.push(`${normalTodayAllDay.length} 项今日全天`)
        if (overdueOpen.length > 0) parts.push(`${overdueOpen.length} 项逾期未完`)
        const preview = [...normalTodayAllDay, ...overdueOpen]
          .slice(0, 2)
          .map((t) => t.title)
          .join('、')
        alarms.push({
          id: stableHashId(`allday-digest:${todayWorkDate}:${target}`),
          triggerAt: target,
          title: `待处理：${parts.join('、')}`,
          body: preview,
          channel: 'allday',
          urgent: false,
          taskId: null,
          allDayWorkDate: todayWorkDate,
          canComplete: false,
          canSnooze: false,
          canMuteToday: true
        })
      }
    }
  }

  // 4. 提前 1 天晚间轻预告（20:00）
  if (allDayEvePreviewEnabled) {
    const tomorrowAllDay = tasks.filter(
      (t) => t.status === 'open' && t.kind === 'anytime' && t.workDate === tomorrowWorkDate
    )
    if (tomorrowAllDay.length > 0) {
      const eveMs = dayjs(todayWorkDate).hour(20).minute(0).second(0).millisecond(0).valueOf()
      if (eveMs > nowMs + 30_000 && eveMs <= horizonMs) {
        const preview = tomorrowAllDay
          .slice(0, 2)
          .map((t) => (t.urgent ? `【紧急】${t.title}` : t.title))
          .join('、')
        alarms.push({
          id: stableHashId(`allday-eve:${tomorrowWorkDate}`),
          triggerAt: eveMs,
          title: `明日全天计划预告（${tomorrowAllDay.length} 项）`,
          body: preview,
          channel: 'allday',
          urgent: false,
          taskId: null,
          allDayWorkDate: tomorrowWorkDate,
          canComplete: false,
          canSnooze: false,
          canMuteToday: false
        })
      }
    }
  }

  return alarms.sort((a, b) => a.triggerAt - b.triggerAt).slice(0, 64)
}

/**
 * 构建 Android 桌面 4×2 小组件快照 JSON。
 */
export function buildWidgetSnapshot(
  tasks: TaskItem[],
  now: Date,
  dayBoundaryHour: number,
  anime: AnimeItem[] = []
): WidgetSnapshot {
  const workDate = getWorkDate(now, dayBoundaryHour)
  const todayOpen = tasks
    .filter((t) => t.status === 'open' && t.workDate === workDate)
    .sort((a, b) => {
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1
      if ((a.kind === 'anytime') !== (b.kind === 'anytime')) return a.kind === 'anytime' ? 1 : -1
      return (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99')
    })

  // 混排当前逻辑日实际播出的连载新番（最多 2 条），过滤非当日置顶番避免天天冒充今日新番
  const todayWeekday = dayjs(workDate).day()
  const todayAnimeItems = selectTodayAiringAnime(anime, workDate, dayBoundaryHour)
    .filter((a) => getAnimeReadyWorkWeekday(a, dayBoundaryHour) === todayWeekday)
    .slice(0, 2)
    .map((a) => {
      const slot = computeSubReadySlot(a.weekday, a.airTime, a.subOffsetMin)
      return {
        id: `anime::${a.id}`,
        title: a.title,
        timeLabel: slot.readyTime,
        urgent: false,
        isAllDay: false,
        isAnime: true
      }
    })

  const overdueCount = tasks.filter((t) => t.status === 'open' && t.workDate < workDate).length

  let nextHint = todayOpen.length === 0 && todayAnimeItems.length === 0 ? '今日已轻松完成' : ''
  if (todayAnimeItems.length > 0) {
    nextHint = `${todayAnimeItems[0].timeLabel} ${todayAnimeItems[0].title}`
  } else if (todayOpen.length > 0) {
    const timed = todayOpen.find((t) => t.kind !== 'anytime' && t.startTime)
    if (timed) {
      nextHint = `下一条：${timed.startTime} ${timed.title}`
    } else {
      nextHint = `全天待办：${todayOpen[0].title}`
    }
  }
  if (overdueCount > 0) {
    nextHint = nextHint ? `${nextHint}（另 ${overdueCount} 项逾期）` : `${overdueCount} 项逾期未完`
  }

  const taskRows = todayOpen.slice(0, Math.max(0, 8 - todayAnimeItems.length)).map((t) => ({
    id: t.id,
    title: t.title,
    timeLabel:
      t.kind === 'anytime'
        ? '全天'
        : t.kind === 'range' && t.endTime
          ? `${t.startTime}–${t.endTime}`
          : t.startTime ?? '全天',
    urgent: t.urgent,
    isAllDay: t.kind === 'anytime',
    isAnime: false
  }))

  return {
    workDate,
    dateLabel: formatWorkDateLabel(workDate),
    openCount: todayOpen.length + todayAnimeItems.length,
    overdueCount,
    nextHint,
    tasks: [...todayAnimeItems, ...taskRows],
    openTaskIds: tasks.filter((t) => t.status === 'open').map((t) => t.id),
    updatedAt: now.getTime()
  }
}
