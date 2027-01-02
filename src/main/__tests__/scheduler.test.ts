import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AlertItem } from '../../shared/types'
import { ReminNoteDb } from '../db'
import { ReminderScheduler } from '../scheduler'

describe('main/scheduler urgent alerts', () => {
  let tempRoot = ''
  let db: ReminNoteDb

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'reminnote-sched-'))
    db = new ReminNoteDb(join(tempRoot, 'test.sqlite'))
  })

  afterEach(() => {
    db.close()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('错过的多个任务中，紧急任务独立投递绝不并入汇总', () => {
    const createdAt = new Date('2026-12-29T16:00:00').getTime()
    const now = new Date('2026-12-29T18:00:00')
    db.createTask(
      {
        title: '紧急关火',
        kind: 'time',
        workDate: '2026-12-29',
        startTime: '17:00',
        urgent: true
      },
      createdAt
    )
    db.createTask(
      {
        title: '普通事项 A',
        kind: 'time',
        workDate: '2026-12-29',
        startTime: '17:10',
        urgent: false
      },
      createdAt
    )
    db.createTask(
      {
        title: '普通事项 B',
        kind: 'time',
        workDate: '2026-12-29',
        startTime: '17:20',
        urgent: false
      },
      createdAt
    )

    const delivered: AlertItem[] = []
    const scheduler = new ReminderScheduler({
      getConfig: () => ({
        dayBoundaryHour: 4,
        quietEnabled: true,
        quietStart: '00:00',
        quietEnd: '23:59'
      }),
      getDb: () => db,
      onDeliverAlert: (item) => delivered.push(item),
      onWorkDateChanged: () => {},
      onQuietStateChanged: () => {}
    })

    scheduler.tick(now)

    expect(delivered).toHaveLength(2)
    const urgentAlert = delivered.find((a) => a.title === '紧急关火')
    const summaryAlert = delivered.find((a) => a.isSummary)
    expect(urgentAlert?.urgent).toBe(true)
    expect(urgentAlert?.sub).toContain('紧急到点')
    expect(summaryAlert?.missedCount).toBe(2)
  })

  it('全天计划开机首弹、含昨日未完汇总与次日晚间预告集成验证', () => {
    const t20 = new Date('2027-01-06T20:30:00')
    db.createTask(
      { title: '昨日未完项', kind: 'anytime', workDate: '2027-01-05' },
      t20.getTime() - 86_400_000
    )
    db.createTask(
      { title: '今日全天项', kind: 'anytime', workDate: '2027-01-06' },
      t20.getTime() - 3_600_000
    )
    db.createTask(
      { title: '1月7日重要全天', kind: 'anytime', workDate: '2027-01-07' },
      t20.getTime() - 3_600_000
    )

    const delivered: AlertItem[] = []
    const scheduler = new ReminderScheduler({
      getConfig: () => ({
        dayBoundaryHour: 4,
        quietEnabled: false,
        quietStart: '23:30',
        quietEnd: '08:00',
        allDayReminderIntervalHours: 3,
        allDayEvePreviewEnabled: true
      }),
      getDb: () => db,
      onDeliverAlert: (item) => delivered.push(item),
      onWorkDateChanged: () => {},
      onQuietStateChanged: () => {}
    })

    scheduler.tick(t20)
    expect(delivered.map((d) => d.allDayScope)).toEqual(['summary', 'eve'])
    expect(delivered[0].title).toContain('1 项今日全天')
    expect(delivered[0].title).toContain('1 项昨日未完')
    expect(delivered[1].sub).toContain('1月7日重要全天')

    // 紧接着再 tick 一次不应重复弹出
    delivered.length = 0
    scheduler.tick(new Date(t20.getTime() + 60_000))
    expect(delivered).toHaveLength(0)
  })
})
