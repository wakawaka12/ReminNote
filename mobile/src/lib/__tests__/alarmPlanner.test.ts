import dayjs from 'dayjs'
import { describe, expect, it } from 'vitest'
import type { AnimeItem, TaskItem } from '@shared/types'
import { buildUpcomingAlarms, buildWidgetSnapshot } from '../alarmPlanner'

function makeTask(overrides: Partial<TaskItem>): TaskItem {
  return {
    id: 't-1',
    title: '测试计划',
    kind: 'anytime',
    workDate: '2027-01-03',
    startTime: null,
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

function makeAnime(overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id: 'bgm-400602',
    bgmSubjectId: 400602,
    title: '葬送的芙莉莲',
    posterKey: 'frieren',
    posterUrl: null,
    mode: 'airing',
    collectionStatus: 'watching',
    airDate: '2026-10-01',
    weekday: 5,
    airTime: '23:00',
    subOffsetMin: 60,
    currentEp: 10,
    watchedEp: 5,
    totalEp: 28,
    score: 8.8,
    rank: 20,
    userRate: null,
    pinned: false,
    updatedAt: 1000,
    ...overrides
  }
}

describe('mobile/alarmPlanner', () => {
  it('所有闹钟 ID 严格落在 100..199_999_999 安全范围内防 32 位溢出', () => {
    const now = new Date('2027-01-03T10:00:00')
    const alarms = buildUpcomingAlarms({
      tasks: [
        makeTask({ id: 't-urgent', title: '交报告', urgent: true }),
        makeTask({ id: 't-time', kind: 'time', startTime: '14:30', title: '开会' })
      ],
      anime: [makeAnime()],
      now,
      dayBoundaryHour: 4,
      quietEnabled: false,
      quietStart: '23:30',
      quietEnd: '08:00',
      allDayIntervalHours: 3,
      allDayEvePreviewEnabled: true,
      mutedWorkDate: null
    })
    expect(alarms.length).toBeGreaterThanOrEqual(3)
    for (const a of alarms) {
      expect(a.id).toBeGreaterThanOrEqual(100)
      expect(a.id).toBeLessThan(200_000_000)
    }
    expect(alarms.some((a) => a.channel === 'anime')).toBe(true)
  })

  it('深夜 >= 22:00 时紧急全天滚动至次日 09:00 起算而非凌晨轰炸', () => {
    const now = new Date('2027-01-03T22:30:00')
    const alarms = buildUpcomingAlarms({
      tasks: [makeTask({ id: 't-u', title: '体检', urgent: true, workDate: '2027-01-03' })],
      anime: [],
      now,
      dayBoundaryHour: 4,
      quietEnabled: false,
      quietStart: '23:30',
      quietEnd: '08:00',
      allDayIntervalHours: 3,
      allDayEvePreviewEnabled: false,
      mutedWorkDate: null
    })
    const urgent = alarms.filter((a) => a.urgent)
    expect(urgent.length).toBeGreaterThan(0)
    expect(dayjs(urgent[0].triggerAt).format('YYYY-MM-DD HH:mm')).toBe('2027-01-04 09:00')
  })

  it('凌晨 < boundaryHour 时全天提醒锚定到逻辑日 todayWorkDate 而非日历日', () => {
    const now = new Date('2027-01-04T01:30:00')
    const alarms = buildUpcomingAlarms({
      tasks: [makeTask({ id: 't-norm', title: '买菜', workDate: '2027-01-03' })],
      anime: [],
      now,
      dayBoundaryHour: 4,
      quietEnabled: false,
      quietStart: '23:30',
      quietEnd: '08:00',
      allDayIntervalHours: 3,
      allDayEvePreviewEnabled: false,
      mutedWorkDate: null
    })
    // 锚定在 2027-01-03 09:00..22:00 均已过去，不应在 2027-01-04 09:00 误排前一天的普通全天
    expect(alarms).toHaveLength(0)
  })

  it('buildWidgetSnapshot 在小组件中混排最多 2 部今日新番并包含 openTaskIds', () => {
    // 周五中午：周五 23:00 + 60m = 周六 00:00（< 凌晨换日 04:00，逻辑播放日仍属周五）
    const now = new Date('2027-01-01T12:00:00')
    const snap = buildWidgetSnapshot(
      [makeTask({ id: 't-today', workDate: '2027-01-01', title: '喝水' })],
      now,
      4,
      [
        makeAnime({ id: 'a1', title: '新番一', weekday: 5, airTime: '23:00', subOffsetMin: 60 }),
        makeAnime({ id: 'a2', title: '新番二', weekday: 5, airTime: '23:30', subOffsetMin: 60 }),
        makeAnime({ id: 'a3', title: '新番三', weekday: 5, airTime: '23:45', subOffsetMin: 60 })
      ]
    )
    const animeRows = snap.tasks.filter((t) => t.isAnime)
    expect(animeRows).toHaveLength(2)
    expect(animeRows[0].title).toContain('新番一')
    expect(snap.openTaskIds).toEqual(['t-today'])
  })

  it('免打扰时段内的非紧急定时任务自动顺延至免打扰结束而非丢弃', () => {
    const now = new Date('2027-01-03T10:00:00')
    const alarms = buildUpcomingAlarms({
      tasks: [makeTask({ id: 't-quiet', title: '睡前喝水', kind: 'time', workDate: '2027-01-03', startTime: '23:45' })],
      anime: [],
      now,
      dayBoundaryHour: 4,
      quietEnabled: true,
      quietStart: '23:30',
      quietEnd: '08:00',
      allDayIntervalHours: 0,
      allDayEvePreviewEnabled: false,
      mutedWorkDate: null
    })
    expect(alarms).toHaveLength(1)
    expect(dayjs(alarms[0].triggerAt).format('YYYY-MM-DD HH:mm')).toBe('2027-01-04 08:00')
  })
})
