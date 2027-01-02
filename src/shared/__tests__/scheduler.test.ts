import { describe, expect, it } from 'vitest'
import { compareTasksByLogicalTime, getLogicalTimeMinutes, parseDayBoundaryHour } from '../date'
import {
  computeRollingRepeatSpawns,
  enqueueAlertItem,
  evaluateAllDayReminders,
  evaluateDueTasks,
  getNextRepeatWorkDate,
  getNextWorkDayStartTimestamp,
  getTaskTriggerTimestamp,
  isWithinQuietHours
} from '../scheduler'
import type { AlertItem, ReminderStateRow, TaskItem } from '../types'

function makeTask(overrides: Partial<TaskItem>): TaskItem {
  return {
    id: 't1',
    title: '测试任务',
    kind: 'time',
    workDate: '2026-12-27',
    startTime: '14:00',
    endTime: null,
    repeatRule: 'none',
    urgent: false,
    imagePath: null,
    status: 'open',
    sourceNoteId: null,
    createdAt: 0,
    updatedAt: 0,
    completedAt: null,
    ...overrides
  }
}

describe('scheduler pure helpers', () => {
  it('getTaskTriggerTimestamp 正确处理普通时段与熬夜凌晨时段', () => {
    const normal = makeTask({ workDate: '2026-12-27', startTime: '14:30' })
    expect(getTaskTriggerTimestamp(normal, 4)).toBe(new Date('2026-12-27T14:30:00').getTime())

    const lateNight = makeTask({ workDate: '2026-12-27', startTime: '01:00' })
    expect(getTaskTriggerTimestamp(lateNight, 4)).toBe(new Date('2026-12-28T01:00:00').getTime())

    const anytime = makeTask({ kind: 'anytime', startTime: null })
    expect(getTaskTriggerTimestamp(anytime, 4)).toBeNull()
  })

  it('getLogicalTimeMinutes 与 compareTasksByLogicalTime 按熬夜换日顺序排列时间轴', () => {
    expect(getLogicalTimeMinutes('12:30', 4)).toBe(750)
    expect(getLogicalTimeMinutes('17:30', 4)).toBe(1050)
    expect(getLogicalTimeMinutes('01:00', 4)).toBe(1500)

    const items = [
      makeTask({ id: 'night', startTime: '01:00' }),
      makeTask({ id: 'evening', startTime: '17:30' }),
      makeTask({ id: 'noon', startTime: '12:30' })
    ]
    items.sort((a, b) => compareTasksByLogicalTime(a, b, 4))
    expect(items.map((t) => t.id)).toEqual(['noon', 'evening', 'night'])
  })

  it('getNextRepeatWorkDate 正确处理 daily / weekday / weekly / none', () => {
    expect(getNextRepeatWorkDate('2026-12-27', 'none')).toBeNull()
    expect(getNextRepeatWorkDate('2026-12-27', 'daily')).toBe('2026-12-28')
    expect(getNextRepeatWorkDate('2026-12-27', 'weekly')).toBe('2027-01-03')
    // 2026-12-25 是周五，跳过周六周日滚动到周一 2026-12-28
    expect(getNextRepeatWorkDate('2026-12-25', 'weekday')).toBe('2026-12-28')
  })

  it('computeRollingRepeatSpawns 支持 7 天预览、忘打卡续滚、不复活历史与单日删除保护', () => {
    const dailyTomorrow = makeTask({
      id: 'd1',
      title: '吃维生素',
      workDate: '2027-01-03',
      startTime: '12:30',
      repeatRule: 'daily'
    })
    const dailySpawns = computeRollingRepeatSpawns([dailyTomorrow], '2027-01-02', 7)
    expect(dailySpawns.map((s) => s.workDate)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09'
    ])

    // weekday 跳过周末
    const weekdayTask = makeTask({
      id: 'wd1',
      title: '晨会',
      workDate: '2027-01-01', // 周五
      startTime: '09:30',
      repeatRule: 'weekday'
    })
    const wdSpawns = computeRollingRepeatSpawns([weekdayTask], '2027-01-02', 7)
    expect(wdSpawns.map((s) => s.workDate)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08'
    ])

    // weekly 预览下周同日
    const weeklyTask = makeTask({
      id: 'wk1',
      title: '周报',
      workDate: '2027-01-02',
      startTime: '18:00',
      repeatRule: 'weekly'
    })
    expect(computeRollingRepeatSpawns([weeklyTask], '2027-01-02', 7).map((s) => s.workDate)).toEqual([
      '2027-01-09'
    ])

    // 10 天前忘记打卡 -> 跳过过去日期，从 today 起生成一周
    const forgotten = makeTask({
      id: 'f1',
      title: '喝水',
      workDate: '2026-12-23',
      startTime: '10:00',
      repeatRule: 'daily'
    })
    expect(computeRollingRepeatSpawns([forgotten], '2027-01-02', 7).map((s) => s.workDate)).toEqual([
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08'
    ])

    // 全部已完成的历史系列绝不复活
    const stoppedSeries = makeTask({
      id: 's1',
      title: '吃钙片',
      workDate: '2027-01-02',
      status: 'done',
      repeatRule: 'daily'
    })
    expect(computeRollingRepeatSpawns([stoppedSeries], '2027-01-02', 7)).toEqual([])

    // 删除中间某一天（latestDate >= horizonDate）不自动补回该天
    const keepStart = makeTask({ id: 'k1', title: '散步', workDate: '2027-01-02', repeatRule: 'daily' })
    const keepEnd = makeTask({ id: 'k2', title: '散步', workDate: '2027-01-08', repeatRule: 'daily' })
    expect(computeRollingRepeatSpawns([keepStart, keepEnd], '2027-01-02', 7)).toEqual([])
  })

  it('isWithinQuietHours 支持跨午夜区间、同日区间与关闭态', () => {
    expect(isWithinQuietHours(new Date('2026-12-27T23:45:00'), false, '23:30', '08:00')).toBe(false)
    expect(isWithinQuietHours(new Date('2026-12-27T23:45:00'), true, '23:30', '08:00')).toBe(true)
    expect(isWithinQuietHours(new Date('2026-12-28T07:59:00'), true, '23:30', '08:00')).toBe(true)
    expect(isWithinQuietHours(new Date('2026-12-28T08:00:00'), true, '23:30', '08:00')).toBe(false)
    expect(isWithinQuietHours(new Date('2026-12-27T13:30:00'), true, '13:00', '14:00')).toBe(true)
    expect(isWithinQuietHours(new Date('2026-12-27T14:05:00'), true, '13:00', '14:00')).toBe(false)
  })

  it('evaluateDueTasks 正确区分 normalDue、missedDue、Snooze 与已触发', () => {
    const nowMs = new Date('2026-12-27T15:00:00').getTime()
    const tNormal = makeTask({ id: 'normal', startTime: '14:55' })
    const tMissed = makeTask({ id: 'missed', startTime: '14:00' })
    const tFuture = makeTask({ id: 'future', startTime: '16:00' })
    const tFired = makeTask({ id: 'fired', startTime: '14:50' })
    const tSnoozeWait = makeTask({ id: 'snooze-wait', startTime: '14:00' })
    const tSnoozeDue = makeTask({ id: 'snooze-due', startTime: '14:00' })

    const states = new Map<string, ReminderStateRow>([
      [
        'fired',
        { entityType: 'task', entityId: 'fired', snoozedUntil: null, lastFiredAt: nowMs - 60_000, fireCount: 1 }
      ],
      [
        'snooze-wait',
        { entityType: 'task', entityId: 'snooze-wait', snoozedUntil: nowMs + 600_000, lastFiredAt: null, fireCount: 1 }
      ],
      [
        'snooze-due',
        { entityType: 'task', entityId: 'snooze-due', snoozedUntil: nowMs - 1_000, lastFiredAt: null, fireCount: 1 }
      ]
    ])

    const { normalDue, missedDue } = evaluateDueTasks(
      [tNormal, tMissed, tFuture, tFired, tSnoozeWait, tSnoozeDue],
      states,
      nowMs,
      4
    )

    expect(normalDue.map((t) => t.id)).toEqual(['normal', 'snooze-due'])
    expect(missedDue.map((t) => t.id)).toEqual(['missed'])
  })

  it('创建时已过点的任务静默跳过，不会进入 normalDue 或 missedDue', () => {
    const nowMs = new Date('2026-12-27T23:14:00').getTime()
    const createdPast = makeTask({
      id: 'past-created',
      startTime: '14:00',
      createdAt: nowMs - 10_000
    })
    const createdBefore = makeTask({
      id: 'real-missed',
      startTime: '14:00',
      createdAt: new Date('2026-12-27T10:00:00').getTime()
    })

    const { normalDue, missedDue } = evaluateDueTasks(
      [createdPast, createdBefore],
      new Map(),
      nowMs,
      4
    )

    expect(normalDue).toEqual([])
    expect(missedDue.map((t) => t.id)).toEqual(['real-missed'])
  })

  it('evaluateAllDayReminders 支持首弹、3h 复弹、今日静默持久化、合并与紧急独立穿透', () => {
    const today = '2027-01-07'
    const tomorrow = '2027-01-08'
    const t9 = new Date('2027-01-07T09:00:00')
    const t11 = new Date('2027-01-07T11:00:00')
    const t12 = new Date('2027-01-07T12:00:00')
    const t20 = new Date('2027-01-07T20:00:00')

    const single = makeTask({ id: 'ad1', title: '1月7日办事', kind: 'anytime', workDate: today, startTime: null })
    const urgentAd = makeTask({
      id: 'adu',
      title: '缴水电费',
      kind: 'anytime',
      workDate: today,
      startTime: null,
      urgent: true
    })
    const tmr = makeTask({
      id: 'tmr1',
      title: '体检',
      kind: 'anytime',
      workDate: tomorrow,
      startTime: null,
      urgent: true
    })

    // 首次开机：紧急独立一条 + 普通单条一条
    const first = evaluateAllDayReminders({
      todayWorkDate: today,
      tomorrowWorkDate: tomorrow,
      now: t9,
      boundaryHour: 4,
      intervalHours: 3,
      evePreviewEnabled: true,
      todayAllDayTasks: [single, urgentAd],
      tomorrowAllDayTasks: [tmr],
      overdueTasks: [],
      taskStates: new Map(),
      allDayStates: new Map()
    })
    expect(first).toHaveLength(2)
    expect(first[0].alert.urgent).toBe(true)
    expect(first[1].alert.allDayScope).toBe('single')

    // 2h 后（11:00）重启 -> 未满 3h 不重弹
    const taskStates = new Map<string, ReminderStateRow>([
      ['adu', { entityType: 'task', entityId: 'adu', snoozedUntil: null, lastFiredAt: t9.getTime(), fireCount: 1 }]
    ])
    const allDayStates = new Map<string, ReminderStateRow>([
      ['digest::2027-01-07', { entityType: 'allday', entityId: 'digest::2027-01-07', snoozedUntil: null, lastFiredAt: t9.getTime(), fireCount: 1 }]
    ])
    expect(
      evaluateAllDayReminders({
        todayWorkDate: today,
        tomorrowWorkDate: tomorrow,
        now: t11,
        boundaryHour: 4,
        intervalHours: 3,
        evePreviewEnabled: true,
        todayAllDayTasks: [single, urgentAd],
        tomorrowAllDayTasks: [tmr],
        overdueTasks: [],
        taskStates,
        allDayStates
      })
    ).toHaveLength(0)

    // 3h 后（12:00）复弹
    expect(
      evaluateAllDayReminders({
        todayWorkDate: today,
        tomorrowWorkDate: tomorrow,
        now: t12,
        boundaryHour: 4,
        intervalHours: 3,
        evePreviewEnabled: true,
        todayAllDayTasks: [single, urgentAd],
        tomorrowAllDayTasks: [tmr],
        overdueTasks: [],
        taskStates,
        allDayStates
      })
    ).toHaveLength(2)

    // 普通全天点「今日静默」且全局间隔关闭(0)：普通不再弹，紧急全天仍独立每 3h 兜底；20:00 触发次日预告
    const mutedUntil = getNextWorkDayStartTimestamp(today, 4)
    const mutedStates = new Map<string, ReminderStateRow>([
      ['digest::2027-01-07', { entityType: 'allday', entityId: 'digest::2027-01-07', snoozedUntil: mutedUntil, lastFiredAt: null, fireCount: 0 }]
    ])
    const evening = evaluateAllDayReminders({
      todayWorkDate: today,
      tomorrowWorkDate: tomorrow,
      now: t20,
      boundaryHour: 4,
      intervalHours: 0,
      evePreviewEnabled: true,
      todayAllDayTasks: [single, urgentAd],
      tomorrowAllDayTasks: [tmr],
      overdueTasks: [],
      taskStates,
      allDayStates: mutedStates
    })
    expect(evening.map((e) => e.alert.allDayScope)).toEqual(['single', 'eve'])
    expect(evening[0].alert.urgent).toBe(true)
    expect(evening[1].alert.sub).toContain('【紧急】体检')
  })

  it('parseDayBoundaryHour 正确保留 0 点并安全回退空值', () => {
    expect(parseDayBoundaryHour('0', 4)).toBe(0)
    expect(parseDayBoundaryHour(0, 4)).toBe(0)
    expect(parseDayBoundaryHour('', 4)).toBe(4)
    expect(parseDayBoundaryHour(undefined, 4)).toBe(4)
  })

  it('computeRollingRepeatSpawns 对超过 400 天未打开的旧每日任务快进到今日窗口', () => {
    const oldDaily = makeTask({
      id: 'old-daily',
      title: '喝水',
      kind: 'time',
      workDate: '2025-01-01',
      startTime: '10:00',
      repeatRule: 'daily',
      status: 'open'
    })
    const spawns = computeRollingRepeatSpawns([oldDaily], '2027-01-02', 7)
    expect(spawns.length).toBe(7)
    expect(spawns[0].workDate).toBe('2027-01-02')
    expect(spawns[6].workDate).toBe('2027-01-08')
  })
})

function makeAlert(overrides: Partial<AlertItem>): AlertItem {
  return {
    id: 'a1',
    kind: 'task',
    title: '测试提醒',
    sub: '12:00 到点',
    createdAt: 1000,
    ...overrides
  }
}

describe('enqueueAlertItem', () => {
  it('紧急提醒插到普通提醒之前，且多个紧急提醒之间保持 FIFO', () => {
    const n1 = makeAlert({ id: 'n1', urgent: false })
    const u1 = makeAlert({ id: 'u1', urgent: true })
    const u2 = makeAlert({ id: 'u2', urgent: true })

    let queue: AlertItem[] = []
    queue = enqueueAlertItem(queue, n1)
    queue = enqueueAlertItem(queue, u1)
    queue = enqueueAlertItem(queue, u2)

    expect(queue.map((a) => a.id)).toEqual(['u1', 'u2', 'n1'])
  })

  it('多条普通提醒保持 FIFO 顺序，不覆盖队首', () => {
    const n1 = makeAlert({ id: 'n1', urgent: false })
    const n2 = makeAlert({ id: 'n2', urgent: false })
    const n3 = makeAlert({ id: 'n3', urgent: false })

    let queue: AlertItem[] = []
    queue = enqueueAlertItem(queue, n1)
    queue = enqueueAlertItem(queue, n2)
    queue = enqueueAlertItem(queue, n3)

    expect(queue.map((a) => a.id)).toEqual(['n1', 'n2', 'n3'])
  })

  it('同 id 更新去重并按新优先级重新定位', () => {
    const n1 = makeAlert({ id: 'n1', title: '旧标题', urgent: false })
    const n2 = makeAlert({ id: 'n2', urgent: false })
    const n1Urgent = makeAlert({ id: 'n1', title: '升级紧急', urgent: true })

    let queue: AlertItem[] = [n1, n2]
    queue = enqueueAlertItem(queue, n1Urgent)

    expect(queue.map((a) => a.id)).toEqual(['n1', 'n2'])
    expect(queue[0].title).toBe('升级紧急')
    expect(queue[0].urgent).toBe(true)
  })

  it('超过 maxItems 从尾部截断且保留紧急项', () => {
    const u1 = makeAlert({ id: 'u1', urgent: true })
    const u2 = makeAlert({ id: 'u2', urgent: true })
    const n1 = makeAlert({ id: 'n1', urgent: false })
    const n2 = makeAlert({ id: 'n2', urgent: false })

    let queue: AlertItem[] = [n1, n2]
    queue = enqueueAlertItem(queue, u1, 3)
    queue = enqueueAlertItem(queue, u2, 3)

    expect(queue.map((a) => a.id)).toEqual(['u1', 'u2', 'n1'])
  })

  it('同 taskId 不同 id 的周期复弹提醒自动去重替换，避免重复入队', () => {
    const first = makeAlert({ id: 'allday-urgent-t1-1000', taskId: 't1', urgent: true, sub: '09:00' })
    const other = makeAlert({ id: 't2-2000', taskId: 't2', urgent: false, sub: '10:00' })
    const second = makeAlert({ id: 'allday-urgent-t1-3000', taskId: 't1', urgent: true, sub: '12:00' })

    let queue: AlertItem[] = []
    queue = enqueueAlertItem(queue, first)
    queue = enqueueAlertItem(queue, other)
    queue = enqueueAlertItem(queue, second)

    expect(queue.map((a) => a.id)).toEqual(['allday-urgent-t1-3000', 't2-2000'])
  })

  it('同 allDayScope + allDayWorkDate 的汇总提醒自动去重替换', () => {
    const s1 = makeAlert({
      id: 'allday-digest-1',
      isSummary: true,
      allDayScope: 'summary',
      allDayWorkDate: '2027-01-03',
      title: '旧汇总'
    })
    const s2 = makeAlert({
      id: 'allday-digest-2',
      isSummary: true,
      allDayScope: 'summary',
      allDayWorkDate: '2027-01-03',
      title: '新汇总'
    })

    let queue: AlertItem[] = []
    queue = enqueueAlertItem(queue, s1)
    queue = enqueueAlertItem(queue, s2)

    expect(queue).toHaveLength(1)
    expect(queue[0].title).toBe('新汇总')
  })
})
