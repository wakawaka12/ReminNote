import dayjs from 'dayjs'
import { getPublicEndpoints } from './endpoints'
import type {
  AnimeItem,
  AnimeMode,
  AnimeSortBy,
  BangumiCandidate,
  ReminderStateRow
} from './types'

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/**
 * 规范化番剧封面 URL：去除首尾空白，并将 // 或 http:// 升级为 https://。
 */
export function normalizePosterUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return null
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice('http://'.length)}`
  return trimmed
}

/**
 * 生成封面加载候选线路：若配置了可选反代前缀则优先走反代，失败自动回退官方源。
 */
export function buildPosterCandidateUrls(
  posterUrl: string | null | undefined,
  imgProxyPrefix?: string | null
): string[] {
  const normalized = normalizePosterUrl(posterUrl)
  if (!normalized) return []
  const prefix = (imgProxyPrefix ?? getPublicEndpoints().bangumiImgProxyPrefix)?.replace(/\/+$/, '')
  const match = /^https:\/\/lain\.bgm\.tv(\/(?:r\/\d+\/)?pic\/.+)$/i.exec(normalized)
  if (prefix && match) {
    return [`${prefix}${match[1]}`, normalized]
  }
  return [normalized]
}

/**
 * 推断番剧属于「连载新番（airing）」还是「老番补番（backlog）」。
 * - 命中当季 /calendar 放送表 -> airing
 * - 开播日期在未来，或开播 ≤120 天且尚未播完（totalEp > 1 && airedCount < totalEp） -> airing
 * - 其余（已完结老番、剧场版/OVA totalEp <= 1） -> backlog
 */
export function inferAnimeMode(
  input: {
    inCalendar?: boolean
    airDate?: string | null
    totalEp?: number
    airedCount?: number
  },
  now: Date = new Date()
): AnimeMode {
  if (input.inCalendar) return 'airing'
  const total = input.totalEp ?? 0
  if (total === 1) return 'backlog'

  if (input.airDate) {
    const start = dayjs(input.airDate)
    if (start.isValid()) {
      const today = dayjs(now).startOf('day')
      if (start.isAfter(today)) return 'airing'
      const daysSinceAir = today.diff(start.startOf('day'), 'day')
      if (daysSinceAir <= 120) {
        if (typeof input.airedCount === 'number' && total > 1 && input.airedCount >= total) {
          return 'backlog'
        }
        return 'airing'
      }
      return 'backlog'
    }
  }

  return 'backlog'
}

/**
 * 判断一部「连载追更」番剧是否已完结、应自动转入「老番补番」。
 * - 在当季放送表内一律保持 airing；
 * - 单集剧场版/OVA，或已播集数 >= 总集数（totalEp > 1）时离线即可判定完结；
 * - 仅当 allowAgeFallback 为 true（已拿到当季放送表）且开播超 120 天时按时间自动归入老番。
 */
export function shouldAutoMoveAiringToBacklog(
  item: Pick<AnimeItem, 'mode' | 'bgmSubjectId' | 'airDate' | 'currentEp' | 'totalEp'>,
  options: {
    inCalendarIds?: ReadonlySet<number>
    allowAgeFallback?: boolean
    now?: Date
  } = {}
): boolean {
  if (item.mode !== 'airing') return false
  if (item.bgmSubjectId && options.inCalendarIds?.has(item.bgmSubjectId)) return false
  const total = item.totalEp ?? 0
  if (total === 1) return true
  if (total > 1 && (item.currentEp ?? 0) >= total) return true
  if (options.allowAgeFallback !== false && item.airDate) {
    const start = dayjs(item.airDate)
    if (start.isValid()) {
      const daysSinceAir = dayjs(options.now ?? new Date())
        .startOf('day')
        .diff(start.startOf('day'), 'day')
      if (daysSinceAir > 120) return true
    }
  }
  return false
}

/**
 * 根据播出星期（0=周日..6=周六）、播出时间（支持 24:00–27:59 日播记法）和熟肉延迟分钟数，
 * 计算熟肉预计就绪的星期、HH:mm 及展示提示文案。
 */
export function computeSubReadySlot(
  weekday: number,
  airTime: string,
  subOffsetMin: number
): { readyWeekday: number; readyTime: string; displayHint: string } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(airTime.trim())
  const baseWeekday = ((weekday % 7) + 7) % 7
  if (!m) {
    return {
      readyWeekday: baseWeekday,
      readyTime: airTime,
      displayHint: `${WEEKDAY_NAMES[baseWeekday]} ${airTime}`
    }
  }

  const rawHour = Number(m[1])
  const rawMin = Number(m[2])
  const totalMin = rawHour * 60 + rawMin + Math.max(0, Math.round(subOffsetMin))
  const dayShift = Math.floor(totalMin / 1440)
  const modMin = ((totalMin % 1440) + 1440) % 1440
  const readyWeekday = (baseWeekday + dayShift) % 7
  const readyHH = String(Math.floor(modMin / 60)).padStart(2, '0')
  const readyMM = String(modMin % 60).padStart(2, '0')
  const readyTime = `${readyHH}:${readyMM}`

  const dayPrefix = readyWeekday === baseWeekday ? '' : `${WEEKDAY_NAMES[readyWeekday]} `
  const displayHint = `${WEEKDAY_NAMES[baseWeekday]} ${airTime} · 熟肉约 ${dayPrefix}${readyTime}`
  return { readyWeekday, readyTime, displayHint }
}

/**
 * 计算该番剧下一次熟肉就绪时间戳（毫秒，严格晚于 now + 3s）。
 * 仅适用于 collectionStatus='watching' && mode='airing' 的追更番剧。
 */
export function getNextSubReadyTimestamp(anime: AnimeItem, now: Date): number | null {
  if (anime.collectionStatus !== 'watching' || anime.mode !== 'airing') return null
  const slot = computeSubReadySlot(anime.weekday, anime.airTime, anime.subOffsetMin)
  const tm = /^(\d{2}):(\d{2})$/.exec(slot.readyTime)
  if (!tm) return null

  const hour = Number(tm[1])
  const minute = Number(tm[2])
  const curDay = now.getDay()
  const diffDays = (slot.readyWeekday - curDay + 7) % 7
  let candidate = dayjs(now)
    .add(diffDays, 'day')
    .hour(hour)
    .minute(minute)
    .second(0)
    .millisecond(0)
  if (candidate.valueOf() <= now.getTime() + 3_000) {
    candidate = candidate.add(7, 'day')
  }
  return candidate.valueOf()
}

/**
 * 计算该番剧在最近一次已经到达（或本周）的熟肉就绪时间戳（毫秒）。
 * 若本周就绪时间尚未到达，则回退 7 天检查上一周（仅在 48 小时窗口内有效触发）。
 */
export function getLatestReadyTimestamp(anime: AnimeItem, now: Date): number | null {
  const slot = computeSubReadySlot(anime.weekday, anime.airTime, anime.subOffsetMin)
  const tm = /^(\d{2}):(\d{2})$/.exec(slot.readyTime)
  if (!tm) return null

  const hour = Number(tm[1])
  const minute = Number(tm[2])
  const curDay = now.getDay()
  const diffDays = slot.readyWeekday - curDay
  const candidate = dayjs(now)
    .add(diffDays, 'day')
    .hour(hour)
    .minute(minute)
    .second(0)
    .millisecond(0)
    .valueOf()

  if (candidate <= now.getTime()) {
    return candidate
  }
  return dayjs(candidate).subtract(7, 'day').valueOf()
}

/**
 * 评估已订阅番剧在当前时刻的防剧透提醒列表：
 * - Snooze 到点优先重弹
 * - 未看更新（watchedEp < currentEp）且最近 48 小时内熟肉已就绪、本次未触发过
 */
export function evaluateDueAnime(
  animeList: AnimeItem[],
  states: Map<string, ReminderStateRow>,
  now: Date
): AnimeItem[] {
  const nowMs = now.getTime()
  const windowMs = 48 * 3600 * 1000
  const due: AnimeItem[] = []

  for (const anime of animeList) {
    const state = states.get(anime.id)
    if (state?.snoozedUntil !== null && state?.snoozedUntil !== undefined) {
      if (state.snoozedUntil <= nowMs) {
        due.push(anime)
      }
      continue
    }

    if (anime.collectionStatus !== 'watching' || anime.mode !== 'airing') continue
    if (anime.watchedEp >= anime.currentEp) continue

    const readyMs = getLatestReadyTimestamp(anime, now)
    if (readyMs === null || readyMs > nowMs) continue
    if (nowMs - readyMs > windowMs) continue
    if (state?.lastFiredAt && state.lastFiredAt >= readyMs) continue

    due.push(anime)
  }

  return due
}

/**
 * 计算熟肉就绪时刻对应的「逻辑工作日星期」（0=周日..6=周六）。
 * 例如周日 23:30 + 60m = 周一 00:30，在 boundaryHour=4 下仍归属周日（0）。
 */
export function getAnimeReadyWorkWeekday(anime: AnimeItem, boundaryHour = 4): number {
  const slot = computeSubReadySlot(anime.weekday, anime.airTime, anime.subOffsetMin)
  const tm = /^(\d{2}):(\d{2})$/.exec(slot.readyTime)
  if (!tm) return slot.readyWeekday
  const readyHour = Number(tm[1])
  if (readyHour < boundaryHour) {
    return (slot.readyWeekday + 6) % 7
  }
  return slot.readyWeekday
}

/**
 * 筛选当前逻辑日应展示在侧边小窗的「当季连载新番」：
 * - 必须为 watching + airing
 * - 命中今日逻辑播放日，或已被用户手动置顶
 * - 置顶优先，其次按播出时间升序、最近更新降序
 */
export function selectTodayAiringAnime(
  animeList: AnimeItem[],
  todayWorkDate: string,
  boundaryHour = 4
): AnimeItem[] {
  const todayWeekday = dayjs(todayWorkDate).day()
  return animeList
    .filter(
      (a) =>
        a.collectionStatus === 'watching' &&
        a.mode === 'airing' &&
        (a.pinned || getAnimeReadyWorkWeekday(a, boundaryHour) === todayWeekday)
    )
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      const timeCmp = a.airTime.localeCompare(b.airTime)
      if (timeCmp !== 0) return timeCmp
      return b.updatedAt - a.updatedAt
    })
}

/**
 * 筛选侧边小窗「补番进度」要展示的老番：
 * - 必须为 watching + backlog
 * - 仅展示有观看记录（watchedEp > 0）或被手动置顶的条目
 * - 置顶优先，其次按最近更新降序、已看集数降序
 */
export function selectActiveBacklogAnime(animeList: AnimeItem[]): AnimeItem[] {
  return animeList
    .filter(
      (a) =>
        a.collectionStatus === 'watching' &&
        a.mode === 'backlog' &&
        (a.pinned || a.watchedEp > 0)
    )
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
      return b.watchedEp - a.watchedEp
    })
}

/**
 * 选择气泡卡片展示的单条亮点番剧：
 * 1. 今日播出的已置顶连载新番
 * 2. 任意手动置顶的「在看」番剧（按最近更新降序）
 * 3. 今日播出的连载新番
 * 4. 有观看记录的老番补番
 * 5. 无符合条目时返回 null（不再硬塞未开看的老番）
 */
export function selectBubbleHighlightAnime(
  animeList: AnimeItem[],
  todayWorkDate: string,
  boundaryHour = 4
): AnimeItem | null {
  const todayAiring = selectTodayAiringAnime(animeList, todayWorkDate, boundaryHour)
  const pinnedTodayAiring = todayAiring.find((a) => a.pinned)
  if (pinnedTodayAiring) return pinnedTodayAiring

  const anyPinned = animeList
    .filter((a) => a.collectionStatus === 'watching' && a.pinned)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (anyPinned) return anyPinned

  if (todayAiring.length > 0) return todayAiring[0]

  const activeBacklog = selectActiveBacklogAnime(animeList)
  return activeBacklog[0] ?? null
}

function compareNullableDesc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return b - a
}

function compareNullableAsc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/**
 * 追番雷达多维排序纯函数（返回新数组，不修改入参）。
 * 未评分/未填写开播日期的条目始终排在末尾。
 */
export function sortAnimeList(list: AnimeItem[], sortBy: AnimeSortBy): AnimeItem[] {
  const copy = list.slice()
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'score_desc': {
        const cmp = compareNullableDesc(a.score, b.score)
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'score_asc': {
        const cmp = compareNullableAsc(a.score, b.score)
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'rank_asc': {
        const cmp = compareNullableAsc(a.rank, b.rank)
        if (cmp !== 0) return cmp
        const scoreCmp = compareNullableDesc(a.score, b.score)
        return scoreCmp !== 0 ? scoreCmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'user_rate_desc': {
        const cmp = compareNullableDesc(a.userRate, b.userRate)
        if (cmp !== 0) return cmp
        const scoreCmp = compareNullableDesc(a.score, b.score)
        return scoreCmp !== 0 ? scoreCmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'air_date_desc': {
        const ad = a.airDate || ''
        const bd = b.airDate || ''
        if (ad === '' && bd !== '') return 1
        if (bd === '' && ad !== '') return -1
        if (ad !== bd) return bd.localeCompare(ad)
        return compareNullableDesc(a.score, b.score)
      }
      case 'progress_desc': {
        const ar = a.totalEp > 0 ? a.watchedEp / a.totalEp : 0
        const br = b.totalEp > 0 ? b.watchedEp / b.totalEp : 0
        if (br !== ar) return br - ar
        if (b.watchedEp !== a.watchedEp) return b.watchedEp - a.watchedEp
        return compareNullableDesc(a.score, b.score)
      }
      case 'title_asc':
        return a.title.localeCompare(b.title, 'zh-CN')
      case 'default':
      default: {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        if (a.weekday !== b.weekday) return a.weekday - b.weekday
        const timeCmp = a.airTime.localeCompare(b.airTime)
        if (timeCmp !== 0) return timeCmp
        return b.updatedAt - a.updatedAt
      }
    }
  })
  return copy
}

export type CandidateSortBy = 'default' | 'score_desc' | 'score_asc' | 'rank_asc' | 'title_asc'

/**
 * 本季新番 / 搜索结果排序纯函数（返回新数组，不修改入参）。
 */
export function sortBangumiCandidates(
  list: BangumiCandidate[],
  sortBy: CandidateSortBy
): BangumiCandidate[] {
  if (sortBy === 'default') return list.slice()
  const copy = list.slice()
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'score_desc': {
        const cmp = compareNullableDesc(a.score ?? null, b.score ?? null)
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'score_asc': {
        const cmp = compareNullableAsc(a.score ?? null, b.score ?? null)
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'rank_asc': {
        const cmp = compareNullableAsc(a.rank ?? null, b.rank ?? null)
        if (cmp !== 0) return cmp
        const scoreCmp = compareNullableDesc(a.score ?? null, b.score ?? null)
        return scoreCmp !== 0 ? scoreCmp : a.title.localeCompare(b.title, 'zh-CN')
      }
      case 'title_asc':
        return a.title.localeCompare(b.title, 'zh-CN')
      default:
        return 0
    }
  })
  return copy
}
