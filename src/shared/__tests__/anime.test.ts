import { afterEach, describe, expect, it } from 'vitest'
import {
  buildPosterCandidateUrls,
  computeSubReadySlot,
  evaluateDueAnime,
  getAnimeReadyWorkWeekday,
  getNextSubReadyTimestamp,
  inferAnimeMode,
  normalizePosterUrl,
  selectActiveBacklogAnime,
  selectBubbleHighlightAnime,
  selectTodayAiringAnime,
  shouldAutoMoveAiringToBacklog,
  sortAnimeList,
  sortBangumiCandidates
} from '../anime'
import { configurePublicEndpoints, resetPublicEndpoints } from '../endpoints'
import type { AnimeItem, ReminderStateRow } from '../types'

const TEST_IMG_PROXY = 'https://proxy.example.com/bgm-img'

afterEach(() => {
  resetPublicEndpoints()
})

function makeAnime(overrides: Partial<AnimeItem>): AnimeItem {
  return {
    id: 'bgm-1',
    bgmSubjectId: 1,
    title: '胆大党',
    posterKey: 'dandadan',
    posterUrl: null,
    mode: 'airing',
    collectionStatus: 'watching',
    airDate: '2026-10-01',
    weekday: 4, // 周四
    airTime: '24:00',
    subOffsetMin: 60,
    currentEp: 12,
    watchedEp: 11,
    totalEp: 12,
    score: null,
    rank: null,
    userRate: null,
    pinned: false,
    updatedAt: 0,
    ...overrides
  }
}

describe('anime sub-offset & alert evaluation', () => {
  it('computeSubReadySlot 正确处理 24:00 日播记法跨日加熟肉偏移', () => {
    const slot = computeSubReadySlot(4, '24:00', 60)
    expect(slot.readyWeekday).toBe(5) // 周五
    expect(slot.readyTime).toBe('01:00')
    expect(slot.displayHint).toBe('周四 24:00 · 熟肉约 周五 01:00')

    const sameDay = computeSubReadySlot(4, '22:30', 45)
    expect(sameDay.readyWeekday).toBe(4)
    expect(sameDay.readyTime).toBe('23:15')
    expect(sameDay.displayHint).toBe('周四 22:30 · 熟肉约 23:15')
  })

  it('evaluateDueAnime 正确触发有更新、跳过已看完与已触发、支持 Snooze 到点重弹', () => {
    // 2026-12-25 是周五 01:30（周四 24:00 + 60m = 周五 01:00 已就绪）
    const now = new Date('2026-12-25T01:30:00')
    const nowMs = now.getTime()

    const dueAnime = makeAnime({ id: 'due' })
    const caughtUp = makeAnime({ id: 'caught-up', watchedEp: 12, currentEp: 12 })
    const fired = makeAnime({ id: 'fired' })
    const snoozed = makeAnime({ id: 'snoozed', watchedEp: 12, currentEp: 12 })
    const notReady = makeAnime({ id: 'not-ready', weekday: 5, airTime: '23:00', subOffsetMin: 60 })

    const states = new Map<string, ReminderStateRow>([
      [
        'fired',
        { entityType: 'anime', entityId: 'fired', snoozedUntil: null, lastFiredAt: nowMs - 10_000, fireCount: 1 }
      ],
      [
        'snoozed',
        { entityType: 'anime', entityId: 'snoozed', snoozedUntil: nowMs - 1_000, lastFiredAt: null, fireCount: 1 }
      ]
    ])

    const due = evaluateDueAnime([dueAnime, caughtUp, fired, snoozed, notReady], states, now)
    expect(due.map((a) => a.id)).toEqual(['due', 'snoozed'])
  })

  it('getNextSubReadyTimestamp 返回下一次连载熟肉就绪时间，老番/已看完收藏返回 null', () => {
    const fri = new Date('2026-12-25T00:30:00') // 周五 00:30
    const upcoming = makeAnime({ weekday: 4, airTime: '24:00', subOffsetMin: 60 }) // 周五 01:00
    const nextMs = getNextSubReadyTimestamp(upcoming, fri)
    expect(nextMs).toBe(new Date('2026-12-25T01:00:00').getTime())

    const passed = new Date('2026-12-25T02:00:00')
    expect(getNextSubReadyTimestamp(upcoming, passed)).toBe(
      new Date('2027-01-01T01:00:00').getTime()
    )

    expect(getNextSubReadyTimestamp(makeAnime({ mode: 'backlog' }), fri)).toBeNull()
    expect(getNextSubReadyTimestamp(makeAnime({ collectionStatus: 'completed' }), fri)).toBeNull()
  })

  it('inferAnimeMode 正确区分连载新番与老番补番，且 backlog 不触发自动提醒', () => {
    const now = new Date('2026-12-27T12:00:00')
    expect(inferAnimeMode({ inCalendar: true, airDate: '2020-01-01', totalEp: 12 }, now)).toBe('airing')
    expect(inferAnimeMode({ inCalendar: false, airDate: '2026-12-01', totalEp: 12, airedCount: 4 }, now)).toBe('airing')
    expect(inferAnimeMode({ inCalendar: false, airDate: '2026-12-01', totalEp: 12, airedCount: 12 }, now)).toBe('backlog')
    expect(inferAnimeMode({ inCalendar: false, airDate: '2020-10-10', totalEp: 12 }, now)).toBe('backlog')
    expect(inferAnimeMode({ inCalendar: false, airDate: '2026-12-20', totalEp: 1 }, now)).toBe('backlog')

    const backlogAnime = makeAnime({ id: 'old', mode: 'backlog', watchedEp: 0, currentEp: 12 })
    const wishAnime = makeAnime({ id: 'wish', mode: 'airing', collectionStatus: 'wish', watchedEp: 0, currentEp: 12 })
    const onHoldAnime = makeAnime({ id: 'hold', mode: 'airing', collectionStatus: 'on_hold', watchedEp: 1, currentEp: 12 })
    const completedAnime = makeAnime({ id: 'done', mode: 'airing', collectionStatus: 'completed', watchedEp: 0, currentEp: 12 })
    const due = evaluateDueAnime(
      [backlogAnime, wishAnime, onHoldAnime, completedAnime],
      new Map(),
      new Date('2026-12-25T01:30:00')
    )
    expect(due).toEqual([])
  })

  it('shouldAutoMoveAiringToBacklog 正确判定完结连载自动转老番', () => {
    const now = new Date('2027-01-02T12:00:00')
    const inCal = new Set([100])
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 100, airDate: '2020-01-01', currentEp: 24, totalEp: 24 },
        { inCalendarIds: inCal, allowAgeFallback: true, now }
      )
    ).toBe(false)
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 200, airDate: '2026-10-03', currentEp: 12, totalEp: 12 },
        { inCalendarIds: inCal, allowAgeFallback: false, now }
      )
    ).toBe(true)
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 201, airDate: '2026-12-20', currentEp: 1, totalEp: 1 },
        { inCalendarIds: inCal, allowAgeFallback: false, now }
      )
    ).toBe(true)
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 202, airDate: '2026-08-01', currentEp: 4, totalEp: 12 },
        { inCalendarIds: inCal, allowAgeFallback: true, now }
      )
    ).toBe(true)
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 202, airDate: '2026-08-01', currentEp: 4, totalEp: 12 },
        { inCalendarIds: inCal, allowAgeFallback: false, now }
      )
    ).toBe(false)
    expect(
      shouldAutoMoveAiringToBacklog(
        { mode: 'airing', bgmSubjectId: 203, airDate: '', currentEp: 2, totalEp: 12 },
        { inCalendarIds: inCal, allowAgeFallback: true, now }
      )
    ).toBe(false)
  })

  it('normalizePosterUrl 与 buildPosterCandidateUrls 正确升级 HTTP 并优先走反代', () => {
    expect(normalizePosterUrl(null)).toBeNull()
    expect(normalizePosterUrl('   ')).toBeNull()
    expect(normalizePosterUrl('//lain.bgm.tv/pic/cover/l/a.jpg')).toBe(
      'https://lain.bgm.tv/pic/cover/l/a.jpg'
    )
    expect(normalizePosterUrl('http://lain.bgm.tv/pic/cover/l/a.jpg')).toBe(
      'https://lain.bgm.tv/pic/cover/l/a.jpg'
    )

    // 默认未配置反代时仅走官方源
    expect(buildPosterCandidateUrls('http://lain.bgm.tv/pic/cover/c/1c/b4/390200_Z9jPp.jpg')).toEqual([
      'https://lain.bgm.tv/pic/cover/c/1c/b4/390200_Z9jPp.jpg'
    ])

    // 配置可选反代后优先走反代并自动回退官方源
    configurePublicEndpoints({ bangumiImgProxyPrefix: TEST_IMG_PROXY })
    expect(buildPosterCandidateUrls('http://lain.bgm.tv/pic/cover/c/1c/b4/390200_Z9jPp.jpg')).toEqual([
      `${TEST_IMG_PROXY}/pic/cover/c/1c/b4/390200_Z9jPp.jpg`,
      'https://lain.bgm.tv/pic/cover/c/1c/b4/390200_Z9jPp.jpg'
    ])
    expect(buildPosterCandidateUrls('https://lain.bgm.tv/pic/cover/l/demo.jpg')).toEqual([
      `${TEST_IMG_PROXY}/pic/cover/l/demo.jpg`,
      'https://lain.bgm.tv/pic/cover/l/demo.jpg'
    ])
    expect(buildPosterCandidateUrls('https://lain.bgm.tv/r/400/pic/cover/l/76/82/443930_Jku1A.jpg')).toEqual([
      `${TEST_IMG_PROXY}/r/400/pic/cover/l/76/82/443930_Jku1A.jpg`,
      'https://lain.bgm.tv/r/400/pic/cover/l/76/82/443930_Jku1A.jpg'
    ])
    expect(buildPosterCandidateUrls('https://example.com/poster.png')).toEqual([
      'https://example.com/poster.png'
    ])
    expect(buildPosterCandidateUrls('')).toEqual([])
  })

  it('按逻辑播放日筛选当季新番、按观看记录与置顶筛选老番补番与气泡亮点', () => {
    // 2026-12-28 为周一（day() === 1）
    const sundayLateAiring = makeAnime({
      id: 'a-sun-late',
      title: '周日深夜档',
      weekday: 0, // 周日 23:30 + 60m = 周一 00:30
      airTime: '23:30',
      subOffsetMin: 60,
      updatedAt: 10
    })
    const mondayAiring = makeAnime({
      id: 'a-mon',
      title: '周一晚间档',
      weekday: 1,
      airTime: '22:00',
      subOffsetMin: 60,
      updatedAt: 20
    })
    const fridayAiring = makeAnime({
      id: 'a-fri',
      title: '周五番',
      weekday: 5,
      airTime: '21:00',
      subOffsetMin: 60,
      updatedAt: 30
    })
    const fridayPinned = makeAnime({
      id: 'a-fri-pin',
      title: '周五置顶番',
      weekday: 5,
      airTime: '23:00',
      subOffsetMin: 60,
      pinned: true,
      updatedAt: 40
    })
    const backlogUnwatched = makeAnime({
      id: 'b-zero',
      title: '未开看老番',
      mode: 'backlog',
      watchedEp: 0,
      updatedAt: 100
    })
    const backlogWatched = makeAnime({
      id: 'b-watched',
      title: '在看老番',
      mode: 'backlog',
      watchedEp: 3,
      updatedAt: 50
    })
    const backlogPinned = makeAnime({
      id: 'b-pinned',
      title: '置顶老番',
      mode: 'backlog',
      watchedEp: 0,
      pinned: true,
      updatedAt: 10
    })

    // 熬夜边界：周日 23:30+60m 在 04:00 换日下仍属周日(0)，在 00:00 换日下属周一(1)
    expect(getAnimeReadyWorkWeekday(sundayLateAiring, 4)).toBe(0)
    expect(getAnimeReadyWorkWeekday(sundayLateAiring, 0)).toBe(1)

    // 今日（周一，boundaryHour=4）只展示周一新番和手动置顶新番（置顶排最前）
    const list = [
      sundayLateAiring,
      mondayAiring,
      fridayAiring,
      fridayPinned,
      backlogUnwatched,
      backlogWatched,
      backlogPinned
    ]
    expect(selectTodayAiringAnime(list, '2026-12-28', 4).map((a) => a.id)).toEqual([
      'a-fri-pin',
      'a-mon'
    ])

    // 老番补番排除 watchedEp === 0 && !pinned，置顶优先
    expect(selectActiveBacklogAnime(list).map((a) => a.id)).toEqual(['b-pinned', 'b-watched'])

    // 气泡亮点：无符合项时返回 null，有置顶项优先展示置顶
    expect(selectBubbleHighlightAnime([backlogUnwatched, fridayAiring], '2026-12-28', 4)).toBeNull()
    expect(selectBubbleHighlightAnime([backlogUnwatched, backlogWatched], '2026-12-28', 4)?.id).toBe(
      'b-watched'
    )
    expect(
      selectBubbleHighlightAnime([backlogWatched, mondayAiring], '2026-12-28', 4)?.id
    ).toBe('a-mon')
    expect(selectBubbleHighlightAnime(list, '2026-12-28', 4)?.id).toBe('a-fri-pin')
  })

  it('sortAnimeList 支持全部 7 种排序且未评分/无日期始终排在末尾', () => {
    const a = makeAnime({
      id: 's-1',
      title: '乙番',
      weekday: 3,
      airTime: '22:00',
      airDate: '2026-10-01',
      watchedEp: 6,
      totalEp: 12,
      score: 8.5,
      rank: 43,
      userRate: 9
    })
    const b = makeAnime({
      id: 's-2',
      title: '甲番',
      weekday: 1,
      airTime: '23:00',
      airDate: '2026-04-01',
      watchedEp: 12,
      totalEp: 12,
      score: 7.2,
      rank: 1200,
      userRate: null
    })
    const c = makeAnime({
      id: 's-3',
      title: '丙番',
      weekday: 5,
      airTime: '21:00',
      airDate: '',
      watchedEp: 0,
      totalEp: 12,
      score: null,
      rank: null,
      userRate: 8,
      pinned: true
    })
    const list = [a, b, c]

    expect(sortAnimeList(list, 'default').map((x) => x.id)).toEqual(['s-3', 's-2', 's-1'])
    expect(sortAnimeList(list, 'score_desc').map((x) => x.id)).toEqual(['s-1', 's-2', 's-3'])
    expect(sortAnimeList(list, 'score_asc').map((x) => x.id)).toEqual(['s-2', 's-1', 's-3'])
    expect(sortAnimeList(list, 'rank_asc').map((x) => x.id)).toEqual(['s-1', 's-2', 's-3'])
    expect(sortAnimeList(list, 'user_rate_desc').map((x) => x.id)).toEqual(['s-1', 's-3', 's-2'])
    expect(sortAnimeList(list, 'air_date_desc').map((x) => x.id)).toEqual(['s-1', 's-2', 's-3'])
    expect(sortAnimeList(list, 'progress_desc').map((x) => x.id)).toEqual(['s-2', 's-1', 's-3'])
    expect(sortAnimeList(list, 'title_asc').map((x) => x.id)).toEqual(['s-3', 's-2', 's-1'])
    // 不修改原数组
    expect(list.map((x) => x.id)).toEqual(['s-1', 's-2', 's-3'])

    // 本季新番 / 搜索结果排序
    const candidates = [
      { subjectId: 1, title: 'B', originalTitle: '', posterUrl: null, weekday: 1, airDate: '', totalEp: 12, score: 7.4, rank: 2000 },
      { subjectId: 2, title: 'A', originalTitle: '', posterUrl: null, weekday: 2, airDate: '', totalEp: 12, score: 8.8, rank: 25 },
      { subjectId: 3, title: 'C', originalTitle: '', posterUrl: null, weekday: 3, airDate: '', totalEp: 12, score: null, rank: null }
    ]
    expect(sortBangumiCandidates(candidates, 'rank_asc').map((x) => x.subjectId)).toEqual([2, 1, 3])
    expect(sortBangumiCandidates(candidates, 'score_desc').map((x) => x.subjectId)).toEqual([2, 1, 3])
    expect(sortBangumiCandidates(candidates, 'score_asc').map((x) => x.subjectId)).toEqual([1, 2, 3])
    expect(sortBangumiCandidates(candidates, 'title_asc').map((x) => x.subjectId)).toEqual([2, 1, 3])
  })
})
