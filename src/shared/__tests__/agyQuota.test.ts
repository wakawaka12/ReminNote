import { describe, expect, it } from 'vitest'
import {
  evaluateQuotaAlerts,
  findDueResetBuckets,
  formatQuotaCountdown,
  formatQuotaResetLocal,
  parseAgyUsageJson
} from '../agyQuota'
import type { AgyQuotaBucket } from '../types'

const SAMPLE_AGY_JSON = JSON.stringify({
  status: 'SUCCESS',
  num_turns: 0,
  usage: { total_tokens: 0 },
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              description: 'Weekly quota',
              window: 'weekly',
              remaining_fraction: 0.6843079,
              reset_time: '2027-01-04T08:56:44Z'
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              description: '5h quota',
              window: '5h',
              remaining_fraction: 0.655099,
              reset_time: '2026-12-31T09:15:22Z'
            }
          ]
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            {
              id: '3p-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 1
            },
            {
              id: '3p-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1
            }
          ]
        }
      ]
    }
  }
})

describe('parseAgyUsageJson', () => {
  it('能解析真实 agy usage JSON 并按组内 5h 在前排序，兼容前后杂讯行与满额无 reset_time', () => {
    const noisy = `[info] checking local session...\n${SAMPLE_AGY_JSON}\nDone.`
    const buckets = parseAgyUsageJson(noisy)

    expect(buckets).toHaveLength(4)
    expect(buckets[0]).toMatchObject({
      id: 'gemini-5h',
      groupShort: 'Gemini',
      window: '5h',
      windowLabel: '5h',
      remainingPct: 66,
      resetTime: '2026-12-31T09:15:22Z'
    })
    expect(buckets[1]).toMatchObject({
      id: 'gemini-weekly',
      groupShort: 'Gemini',
      window: 'weekly',
      windowLabel: '周限',
      remainingPct: 68,
      resetTime: '2027-01-04T08:56:44Z'
    })
    expect(buckets[2]).toMatchObject({
      id: '3p-5h',
      groupShort: 'Claude / GPT',
      window: '5h',
      remainingPct: 100,
      resetTime: null
    })
    expect(buckets[3]).toMatchObject({
      id: '3p-weekly',
      groupShort: 'Claude / GPT',
      window: 'weekly',
      remainingPct: 100,
      resetTime: null
    })
  })

  it('非法输出或异常 status 时抛出明确错误', () => {
    expect(() => parseAgyUsageJson('no json here')).toThrow()
    expect(() => parseAgyUsageJson('{"status":"ERROR"}')).toThrow()
    expect(() => parseAgyUsageJson('{"status":"SUCCESS","command":{"data":{}}}')).toThrow()
  })
})

describe('formatQuotaCountdown & formatQuotaResetLocal', () => {
  const now = Date.parse('2026-12-31T05:00:00Z')

  it('格式化满额、多天、数小时、数分钟与已过期时间', () => {
    expect(formatQuotaCountdown(null, now)).toBe('满额')
    expect(formatQuotaCountdown('invalid', now)).toBe('未知')
    expect(formatQuotaCountdown('2026-12-31T04:59:00Z', now)).toBe('即将重置')
    expect(formatQuotaCountdown('2026-12-31T05:12:00Z', now)).toBe('12分钟后重置')
    expect(formatQuotaCountdown('2026-12-31T07:15:00Z', now)).toBe('2h15m 后重置')
    expect(formatQuotaCountdown('2027-01-02T08:30:00Z', now)).toBe('2天3h 后重置')
  })

  it('formatQuotaResetLocal 返回 MM-DD HH:mm 或空串', () => {
    expect(formatQuotaResetLocal(null)).toBe('')
    expect(formatQuotaResetLocal('not-a-date')).toBe('')
    expect(formatQuotaResetLocal('2026-12-31T09:15:22Z')).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/)
  })
})

describe('evaluateQuotaAlerts', () => {
  const basePrefs = {
    lowThresholdPct: 20,
    notifyLow: true,
    notifyReset: true,
    notifyUrgent: false
  }
  const makeBucket = (overrides: Partial<AgyQuotaBucket> = {}): AgyQuotaBucket => ({
    id: 'gemini-5h',
    groupName: 'Gemini Models',
    groupShort: 'Gemini',
    name: 'Five Hour Limit Remaining',
    window: '5h',
    windowLabel: '5h',
    remainingFraction: 0.15,
    remainingPct: 15,
    resetTime: '2026-12-31T09:15:22Z',
    ...overrides
  })

  it('低额度触发且同周期去重，新周期可再次提醒，并透传 urgent', () => {
    const b1 = makeBucket()
    const first = evaluateQuotaAlerts([], [b1], { ...basePrefs, notifyUrgent: true }, [], [])
    expect(first.alerts).toHaveLength(1)
    expect(first.alerts[0].kind).toBe('low')
    expect(first.alerts[0].urgent).toBe(true)

    const dup = evaluateQuotaAlerts(
      [b1],
      [b1],
      basePrefs,
      first.nextNotifiedLowKeys,
      first.nextNotifiedResetKeys
    )
    expect(dup.alerts).toHaveLength(0)

    const nextCycle = evaluateQuotaAlerts(
      [b1],
      [makeBucket({ resetTime: '2026-12-31T14:15:22Z' })],
      basePrefs,
      first.nextNotifiedLowKeys,
      first.nextNotifiedResetKeys
    )
    expect(nextCycle.alerts).toHaveLength(1)
    expect(nextCycle.alerts[0].kind).toBe('low')
  })

  it('首次加载满额不会误报重置，从低额恢复到满额才触发且去重', () => {
    const full = makeBucket({ remainingFraction: 1, remainingPct: 100, resetTime: null })
    const initialFull = evaluateQuotaAlerts([], [full], basePrefs, [], [])
    expect(initialFull.alerts).toHaveLength(0)

    const low = makeBucket({ remainingFraction: 0.18, remainingPct: 18 })
    const recovered = evaluateQuotaAlerts([low], [full], basePrefs, [], [])
    expect(recovered.alerts).toHaveLength(1)
    expect(recovered.alerts[0].kind).toBe('reset')
    expect(recovered.alerts[0].title).toContain('已重置')

    const dupReset = evaluateQuotaAlerts(
      [low],
      [full],
      basePrefs,
      recovered.nextNotifiedLowKeys,
      recovered.nextNotifiedResetKeys
    )
    expect(dupReset.alerts).toHaveLength(0)
  })

  it('开关关闭时不触发对应提醒', () => {
    const low = makeBucket({ remainingFraction: 0.1, remainingPct: 10 })
    const full = makeBucket({ remainingFraction: 1, remainingPct: 100, resetTime: null })
    const res = evaluateQuotaAlerts(
      [low],
      [full],
      { lowThresholdPct: 20, notifyLow: false, notifyReset: false, notifyUrgent: false },
      [],
      []
    )
    expect(res.alerts).toHaveLength(0)
  })
})

describe('findDueResetBuckets', () => {
  const buckets: AgyQuotaBucket[] = [
    {
      id: 'gemini-5h',
      groupName: 'Gemini Models',
      groupShort: 'Gemini',
      name: '5h',
      window: '5h',
      windowLabel: '5h',
      remainingFraction: 0.5,
      remainingPct: 50,
      resetTime: '2026-12-31T09:00:00Z'
    },
    {
      id: '3p-5h',
      groupName: 'Claude and GPT models',
      groupShort: 'Claude / GPT',
      name: '5h',
      window: '5h',
      windowLabel: '5h',
      remainingFraction: 1,
      remainingPct: 100,
      resetTime: '2026-12-31T08:00:00Z'
    }
  ]

  it('尊重 15s 宽限期、跳过满额与已核验 key', () => {
    const beforeGrace = Date.parse('2026-12-31T09:00:10Z')
    const afterGrace = Date.parse('2026-12-31T09:00:20Z')
    expect(findDueResetBuckets(buckets, beforeGrace, [])).toHaveLength(0)
    expect(findDueResetBuckets(buckets, afterGrace, []).map((b) => b.id)).toEqual(['gemini-5h'])
    expect(
      findDueResetBuckets(buckets, afterGrace, ['gemini-5h::2026-12-31T09:00:00Z'])
    ).toHaveLength(0)
  })
})
