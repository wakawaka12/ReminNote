import dayjs from 'dayjs'
import { shiftWorkDate } from './date'
import type { AlertItem, AllDayReminderInterval, ReminderStateRow, TaskItem, TaskRepeatRule } from './types'

/**
 * 计算定时任务的真实本地触发时间戳（毫秒）。
 * 若 startTime 小时小于熬夜换日边界（例如 01:00 < 04:00），真实触发落在 workDate 次日凌晨。
 */
export function getTaskTriggerTimestamp(task: TaskItem, boundaryHour = 4): number | null {
  if (task.status !== 'open' || task.kind === 'anytime' || !task.startTime) {
    return null
  }
  const match = /^(\d{2}):(\d{2})$/.exec(task.startTime)
  if (!match) return null

  const hour = Number(match[1])
  const minute = Number(match[2])
  let base = dayjs(task.workDate)
  if (!base.isValid()) return null

  if (hour < boundaryHour) {
    base = base.add(1, 'day')
  }
  return base.hour(hour).minute(minute).second(0).millisecond(0).valueOf()
}

/**
 * 根据重复规则计算下一期的逻辑工作日（YYYY-MM-DD）。
 */
export function getNextRepeatWorkDate(
  workDate: string,
  repeatRule: TaskRepeatRule
): string | null {
  if (repeatRule === 'none') return null
  const base = dayjs(workDate)
  if (!base.isValid()) return null

  if (repeatRule === 'daily') {
    return base.add(1, 'day').format('YYYY-MM-DD')
  }
  if (repeatRule === 'weekly') {
    return base.add(7, 'day').format('YYYY-MM-DD')
  }
  // weekday：跳过周六（6）、周日（0）
  let next = base.add(1, 'day')
  while (next.day() === 0 || next.day() === 6) {
    next = next.add(1, 'day')
  }
  return next.format('YYYY-MM-DD')
}

export type RollingRepeatSpawn = {
  title: string
  kind: TaskItem['kind']
  workDate: string
  startTime: string | null
  endTime: string | null
  repeatRule: TaskRepeatRule
  urgent: boolean
  imagePath: string | null
}

/**
 * 为仍在进行中的重复计划（至少存在一条 open 实例）提前滚动生成未来窗口内的实例。
 * - 默认 rollingDays = 7，即预览未来一周（[anchor, anchor + 6]；weekly 至少展望 +7 天）；
 * - 即使前几天忘记打卡，也会跳过已过去的日期并从 todayWorkDate 起继续滚动生成；
 * - 若某系列已无任何 open 实例（如全部完成停用），绝不复活。
 */
export function computeRollingRepeatSpawns(
  allTasks: TaskItem[],
  todayWorkDate: string,
  rollingDays = 7
): RollingRepeatSpawn[] {
  const groups = new Map<string, TaskItem[]>()
  for (const t of allTasks) {
    if (t.status === 'dismissed' || t.repeatRule === 'none') continue
    const key = `${t.title.trim()}\u0000${t.startTime ?? ''}\u0000${t.repeatRule}`
    const arr = groups.get(key)
    if (arr) arr.push(t)
    else groups.set(key, [t])
  }

  const dailyOffset = Math.max(0, Math.round(rollingDays) - 1)
  const out: RollingRepeatSpawn[] = []

  for (const group of groups.values()) {
    const openItems = group.filter((t) => t.status === 'open')
    if (openItems.length === 0) continue

    openItems.sort((a, b) => {
      if (a.workDate !== b.workDate) return b.workDate.localeCompare(a.workDate)
      return b.updatedAt - a.updatedAt
    })
    const template = openItems[0]

    let latestDate = group[0].workDate
    let earliestOpen = openItems[0].workDate
    const existingDates = new Set<string>()
    for (const item of group) {
      existingDates.add(item.workDate)
      if (item.workDate > latestDate) latestDate = item.workDate
      if (item.status === 'open' && item.workDate < earliestOpen) earliestOpen = item.workDate
    }

    const anchorDate = earliestOpen > todayWorkDate ? earliestOpen : todayWorkDate
    const horizonOffset =
      template.repeatRule === 'weekly' ? Math.max(7, dailyOffset) : dailyOffset
    const horizonDate = shiftWorkDate(anchorDate, horizonOffset)
    if (latestDate >= horizonDate) continue

    let cursor = getNextRepeatWorkDate(latestDate, template.repeatRule)
    // 若最后一条记录距今超过数月/数年，直接跳转到 todayWorkDate 附近，避免 400 次循环上限导致停摆
    if (cursor && cursor < todayWorkDate) {
      if (template.repeatRule === 'daily') {
        cursor = todayWorkDate
      } else if (template.repeatRule === 'weekday') {
        const d = dayjs(todayWorkDate)
        cursor = d.day() === 6 ? shiftWorkDate(todayWorkDate, 2) : d.day() === 0 ? shiftWorkDate(todayWorkDate, 1) : todayWorkDate
      } else if (template.repeatRule === 'weekly') {
        const diffDays = dayjs(todayWorkDate).diff(dayjs(cursor), 'day')
        const weeksToSkip = Math.floor(diffDays / 7)
        if (weeksToSkip > 0) cursor = shiftWorkDate(cursor, weeksToSkip * 7)
        while (cursor && cursor < todayWorkDate) {
          cursor = getNextRepeatWorkDate(cursor, 'weekly')
        }
      }
    }
    let guard = 0
    while (cursor && cursor <= horizonDate && guard < 400) {
      guard += 1
      if (cursor >= todayWorkDate && !existingDates.has(cursor)) {
        out.push({
          title: template.title,
          kind: template.kind,
          workDate: cursor,
          startTime: template.startTime,
          endTime: template.endTime,
          repeatRule: template.repeatRule,
          urgent: template.urgent,
          imagePath: template.imagePath
        })
        existingDates.add(cursor)
      }
      cursor = getNextRepeatWorkDate(cursor, template.repeatRule)
    }
  }

  return out
}

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
}

/**
 * 判断指定时间是否处于免打扰时段，支持跨午夜区间（如 23:30–08:00）与同日区间。
 */
export function isWithinQuietHours(
  now: Date,
  enabled: boolean,
  startHHMM: string,
  endHHMM: string
): boolean {
  if (!enabled) return false
  const start = parseMinutes(startHHMM)
  const end = parseMinutes(endHHMM)
  if (start === null || end === null || start === end) return false

  const cur = now.getHours() * 60 + now.getMinutes()
  if (start < end) {
    return cur >= start && cur < end
  }
  return cur >= start || cur < end
}

/**
 * 评估所有未完成定时任务在当前时刻的触发分桶：
 * - normalDue：正常到点或 Snooze 到点
 * - missedDue：未触发过且已超过 missedThresholdMs 的遗漏提醒（开机/休眠补弹汇总用）
 */
export function evaluateDueTasks(
  tasks: TaskItem[],
  states: Map<string, ReminderStateRow>,
  nowMs: number,
  boundaryHour = 4,
  missedThresholdMs = 15 * 60 * 1000
): { normalDue: TaskItem[]; missedDue: TaskItem[] } {
  const normalDue: TaskItem[] = []
  const missedDue: TaskItem[] = []

  for (const task of tasks) {
    const state = states.get(task.id)
    if (state?.snoozedUntil !== null && state?.snoozedUntil !== undefined) {
      if (state.snoozedUntil <= nowMs) {
        normalDue.push(task)
      }
      continue
    }

    if (state?.lastFiredAt) {
      continue
    }

    const triggerMs = getTaskTriggerTimestamp(task, boundaryHour)
    if (triggerMs === null || triggerMs > nowMs) {
      continue
    }

    // 创建时已过点的任务（如晚间补记「今天 14:00」）静默跳过，避免立刻误弹
    const createdMinuteMs = Math.floor(task.createdAt / 60_000) * 60_000
    if (task.createdAt > 0 && triggerMs < createdMinuteMs) {
      continue
    }

    if (nowMs - triggerMs > missedThresholdMs) {
      missedDue.push(task)
    } else {
      normalDue.push(task)
    }
  }

  return { normalDue, missedDue }
}

/**
 * 计算下一个逻辑工作日的起点时间戳（用于「今日静默」持久化截止点）。
 */
export function getNextWorkDayStartTimestamp(workDate: string, boundaryHour = 4): number {
  const nextDate = shiftWorkDate(workDate, 1)
  return dayjs(nextDate).hour(boundaryHour).minute(0).second(0).millisecond(0).valueOf()
}

export type AllDayReminderEmission = {
  entityType: 'task' | 'allday'
  entityId: string
  alert: AlertItem
}

export type EvaluateAllDayInput = {
  todayWorkDate: string
  tomorrowWorkDate: string
  now: Date
  boundaryHour: number
  intervalHours: AllDayReminderInterval
  evePreviewEnabled: boolean
  todayAllDayTasks: TaskItem[]
  tomorrowAllDayTasks: TaskItem[]
  overdueTasks: TaskItem[]
  taskStates: Map<string, ReminderStateRow>
  allDayStates: Map<string, ReminderStateRow>
}

/**
 * 评估全天计划提醒：
 * 1. 今日紧急全天计划逐条独立穿透评估，不受普通全天「今日静默」或关闭普通提醒影响（至少每 3h 兜底）。
 * 2. 今日普通全天计划 + 昨日未完合并评估：开机首次提醒 + 按 intervalHours 复提醒，点「今日静默」当日不再弹。
 * 3. 提前 1 天晚间（20:00–换日前）轻预告明日全天计划一次。
 */
export function evaluateAllDayReminders(input: EvaluateAllDayInput): AllDayReminderEmission[] {
  const {
    todayWorkDate,
    tomorrowWorkDate,
    now,
    boundaryHour,
    intervalHours,
    evePreviewEnabled,
    todayAllDayTasks,
    tomorrowAllDayTasks,
    overdueTasks,
    taskStates,
    allDayStates
  } = input

  const nowMs = now.getTime()
  const emissions: AllDayReminderEmission[] = []
  const urgentToday = todayAllDayTasks.filter((t) => t.urgent && t.status === 'open')
  const normalToday = todayAllDayTasks.filter((t) => !t.urgent && t.status === 'open')
  const urgentTodayIds = new Set(urgentToday.map((t) => t.id))

  // 1. 紧急全天计划：独立穿透与每 (interval || 3)h 复提醒
  const urgentIntervalMs = (intervalHours > 0 ? intervalHours : 3) * 3_600_000
  const urgentIntervalLabel = intervalHours > 0 ? intervalHours : 3
  for (const task of urgentToday) {
    const st = taskStates.get(task.id)
    if (st?.snoozedUntil !== null && st?.snoozedUntil !== undefined && st.snoozedUntil > nowMs) {
      continue
    }
    if (st?.lastFiredAt && nowMs - st.lastFiredAt < urgentIntervalMs) {
      continue
    }
    emissions.push({
      entityType: 'task',
      entityId: task.id,
      alert: {
        id: `allday-urgent-${task.id}-${nowMs}`,
        kind: 'task',
        taskId: task.id,
        urgent: true,
        allDayScope: 'single',
        allDayWorkDate: todayWorkDate,
        title: task.title,
        sub: `今日紧急全天计划 · 未完成将在 ${urgentIntervalLabel}h 后再提醒`,
        createdAt: nowMs
      }
    })
  }

  // 2. 普通今日全天 + 昨日未完兜底（开机首次 + 周期复提醒）
  if (intervalHours > 0) {
    const overdueFiltered = overdueTasks.filter((t) => t.status === 'open' && !urgentTodayIds.has(t.id))
    const totalPending = normalToday.length + overdueFiltered.length
    if (totalPending > 0) {
      const digestId = `digest::${todayWorkDate}`
      const st = allDayStates.get(digestId)
      const mutedToday =
        st?.snoozedUntil !== null && st?.snoozedUntil !== undefined && st.snoozedUntil > nowMs
      const due = !st?.lastFiredAt || nowMs - st.lastFiredAt >= intervalHours * 3_600_000
      if (!mutedToday && due) {
        if (normalToday.length === 1 && overdueFiltered.length === 0) {
          const single = normalToday[0]
          emissions.push({
            entityType: 'allday',
            entityId: digestId,
            alert: {
              id: `allday-single-${single.id}-${nowMs}`,
              kind: 'task',
              taskId: single.id,
              urgent: false,
              allDayScope: 'single',
              allDayWorkDate: todayWorkDate,
              title: single.title,
              sub: `今日全天计划 · 未完成或未静默将在 ${intervalHours}h 后再提醒`,
              createdAt: nowMs
            }
          })
        } else {
          const parts: string[] = []
          if (normalToday.length > 0) parts.push(`${normalToday.length} 项今日全天`)
          if (overdueFiltered.length > 0) parts.push(`${overdueFiltered.length} 项昨日未完`)
          const combined = [...normalToday, ...overdueFiltered]
          const preview = combined
            .slice(0, 2)
            .map((t) => t.title)
            .join('、')
          const suffix = combined.length > 2 ? ` 等 ${combined.length} 项` : ''
          emissions.push({
            entityType: 'allday',
            entityId: digestId,
            alert: {
              id: `allday-digest-${todayWorkDate}-${nowMs}`,
              kind: 'task',
              isSummary: true,
              missedCount: totalPending,
              urgent: false,
              allDayScope: 'summary',
              allDayWorkDate: todayWorkDate,
              title: `待处理：${parts.join('、')}`,
              sub: `${preview}${suffix}`,
              createdAt: nowMs
            }
          })
        }
      }
    }
  }

  // 3. 提前 1 天晚间轻预告（20:00 至熬夜换日前触发一次）
  const nowHour = now.getHours()
  const inEveWindow = nowHour >= 20 || nowHour < boundaryHour
  if (evePreviewEnabled && inEveWindow && tomorrowAllDayTasks.length > 0) {
    const eveId = `eve::${tomorrowWorkDate}`
    const st = allDayStates.get(eveId)
    if (!st?.lastFiredAt) {
      const preview = tomorrowAllDayTasks
        .slice(0, 2)
        .map((t) => (t.urgent ? `【紧急】${t.title}` : t.title))
        .join('、')
      const suffix = tomorrowAllDayTasks.length > 2 ? ` 等 ${tomorrowAllDayTasks.length} 项` : ''
      emissions.push({
        entityType: 'allday',
        entityId: eveId,
        alert: {
          id: `allday-eve-${tomorrowWorkDate}-${nowMs}`,
          kind: 'task',
          isSummary: true,
          missedCount: tomorrowAllDayTasks.length,
          urgent: false,
          allDayScope: 'eve',
          allDayWorkDate: tomorrowWorkDate,
          title: `明日全天计划预告（${tomorrowAllDayTasks.length} 项）`,
          sub: `${preview}${suffix}`,
          createdAt: nowMs
        }
      })
    }
  }

  return emissions
}

function getAlertDedupKey(item: AlertItem): string {
  if (item.taskId) return `task:${item.taskId}`
  if (item.animeId) return `anime:${item.animeId}`
  if (item.allDayScope && item.allDayWorkDate) {
    return `allday:${item.allDayScope}:${item.allDayWorkDate}`
  }
  return `id:${item.id}`
}

/**
 * 将提醒入队并保持去重与优先级：
 * 1. 同 id 或同业务键（taskId / animeId / allDayScope+date）先移除旧项再按新项优先级入队；
 * 2. 紧急提醒插到所有现有紧急项末尾、普通项之前，保持同级 FIFO；
 * 3. 普通提醒追加到队尾；
 * 4. 超出 maxItems 从队尾截断，不挤掉前面的紧急提醒。
 */
export function enqueueAlertItem(
  alerts: AlertItem[],
  item: AlertItem,
  maxItems = 10
): AlertItem[] {
  const key = getAlertDedupKey(item)
  const next = alerts.filter((a) => a.id !== item.id && getAlertDedupKey(a) !== key)
  if (item.urgent) {
    const firstNormalIdx = next.findIndex((a) => !a.urgent)
    if (firstNormalIdx === -1) {
      next.push(item)
    } else {
      next.splice(firstNormalIdx, 0, item)
    }
  } else {
    next.push(item)
  }
  return next.length > maxItems ? next.slice(0, maxItems) : next
}
