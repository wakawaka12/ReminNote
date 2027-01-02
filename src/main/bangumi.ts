import dayjs from 'dayjs'
import { normalizePosterUrl } from '../shared/anime'
import { getPublicEndpoints } from '../shared/endpoints'
import type { AnimeCollectionStatus, BangumiCandidate } from '../shared/types'

const BGM_USER_AGENT = 'wakawaka12/ReminNote/2.5.0 (https://github.com/wakawaka12/ReminNote)'
// 默认走 Bangumi 官方 API；若运行时通过 endpoints.json 配置了可选反代，则优先走反代并自动回退官方
export const BGM_WEB_OFFICIAL_BASE = 'https://bgm.tv'

function getBangumiApiEndpoints(): string[] {
  const proxy = getPublicEndpoints().bangumiApiProxyBase
  return proxy ? [proxy, 'https://api.bgm.tv'] : ['https://api.bgm.tv']
}
const REQUEST_TIMEOUT_MS = 40_000
const PAGE_LIMIT = 50
const MAX_PAGES_PER_STATUS = 10
const PAGE_CONCURRENCY = 2

export type HttpFetcher = (url: string, init?: RequestInit) => Promise<Response>

let httpFetch: HttpFetcher = (url, init) => globalThis.fetch(url, init)

/**
 * 允许主进程注入 Electron net.fetch，以遵循系统代理并复用 Chromium HTTP/2 连接池。
 */
export function setBangumiFetcher(fetcher: HttpFetcher): void {
  httpFetch = fetcher
}

export const STATUS_TO_BGM_TYPE: Record<AnimeCollectionStatus, number> = {
  wish: 1,
  completed: 2,
  watching: 3,
  on_hold: 4
}

export type BangumiEpisode = {
  id: number
  sort: number
  ep: number
  airdate: string
  type: number
}

export type BangumiCollectionEntry = {
  subjectId: number
  collectionStatus: AnimeCollectionStatus
  title: string
  originalTitle: string
  posterUrl: string | null
  weekday: number
  airDate: string
  totalEp: number
  epStatus: number
  score: number | null
  rank: number | null
  userRate: number | null
}

function normalizeScore(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null
  return Math.round(v * 10) / 10
}

function normalizeRank(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  const n = Math.round(v)
  return n > 0 ? n : null
}

function normalizeUserRate(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  const n = Math.round(v)
  return n >= 1 && n <= 10 ? n : null
}

export type BangumiWatchingEntry = BangumiCollectionEntry

function buildHeaders(token?: string | null, withJson = false): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': BGM_USER_AGENT,
    Accept: 'application/json'
  }
  if (withJson) headers['Content-Type'] = 'application/json'
  if (token?.trim()) headers['Authorization'] = `Bearer ${token.trim()}`
  return headers
}

function bgmWeekdayToLocal(id: number | undefined): number {
  if (id === 7) return 0
  if (typeof id === 'number' && id >= 1 && id <= 6) return id
  return 5
}

function pickPoster(images: Record<string, string> | undefined | null): string | null {
  if (!images) return null
  return normalizePosterUrl(
    images['common'] || images['large'] || images['medium'] || images['small'] || null
  )
}

function parseWeekdayFromDate(airDate: string | undefined, fallback = 5): number {
  if (!airDate) return fallback
  const d = dayjs(airDate)
  return d.isValid() ? d.day() : fallback
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return err.name === 'TimeoutError' || err.name === 'AbortError' || err.name === 'TypeError'
}

async function fetchWithFallback(
  path: string,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  let lastErr: unknown
  const endpoints = getBangumiApiEndpoints()
  for (let i = 0; i < endpoints.length; i++) {
    const base = endpoints[i]
    const isLast = i === endpoints.length - 1
    try {
      const res = await httpFetch(`${base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs)
      })
      // 4xx 属于业务错误（如 401/404），直接返回不回退
      if (res.status >= 500 && !isLast) {
        lastErr = new Error(`Bangumi HTTP ${res.status}`)
        continue
      }
      return res
    } catch (err) {
      lastErr = err
      if (!isLast && isRetryableError(err)) {
        continue
      }
      throw err
    }
  }
  throw lastErr
}

async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T> {
  const res = await fetchWithFallback(path, init, timeoutMs)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Bangumi HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`)
  }
  return (await res.json()) as T
}

type RawCalendarDay = {
  weekday?: { id?: number }
  items?: Array<{
    id?: number
    name?: string
    name_cn?: string
    air_date?: string
    eps?: number
    eps_count?: number
    rank?: number
    summary?: string
    rating?: { score?: number; rank?: number }
    images?: Record<string, string>
  }>
}

/**
 * 获取 Bangumi 当季每日放送表（GET /calendar）。
 */
export async function fetchCalendar(token?: string | null): Promise<BangumiCandidate[]> {
  const days = await fetchJson<RawCalendarDay[]>('/calendar', {
    headers: buildHeaders(token)
  })
  const out: BangumiCandidate[] = []
  for (const day of days) {
    const weekday = bgmWeekdayToLocal(day.weekday?.id)
    for (const item of day.items ?? []) {
      if (!item.id) continue
      const originalTitle = item.name?.trim() || ''
      const title = item.name_cn?.trim() || originalTitle || `#${item.id}`
      out.push({
        subjectId: item.id,
        title,
        originalTitle,
        posterUrl: pickPoster(item.images),
        weekday,
        airDate: item.air_date ?? '',
        totalEp: item.eps_count || item.eps || 12,
        score: normalizeScore(item.rating?.score),
        rank: normalizeRank(item.rating?.rank ?? item.rank),
        summary: item.summary ?? ''
      })
    }
  }
  return out
}

type RawV0SearchResp = {
  data?: Array<{
    id?: number
    name?: string
    name_cn?: string
    date?: string
    eps?: number
    score?: number
    rank?: number
    rating?: { score?: number; rank?: number }
    summary?: string
    images?: Record<string, string>
  }>
}

type RawLegacySearchResp = {
  list?: Array<{
    id?: number
    name?: string
    name_cn?: string
    air_date?: string
    eps?: number
    rank?: number
    rating?: { score?: number; rank?: number }
    summary?: string
    images?: Record<string, string>
  }>
}

/**
 * 按关键词搜索动画条目：优先 v0 POST 接口，失败时回退旧版 GET 搜索接口。
 */
export async function searchSubjects(
  keyword: string,
  token?: string | null
): Promise<BangumiCandidate[]> {
  const clean = keyword.trim()
  if (!clean) return []

  try {
    const resp = await fetchJson<RawV0SearchResp>('/v0/search/subjects?limit=12&offset=0', {
      method: 'POST',
      headers: buildHeaders(token, true),
      body: JSON.stringify({
        keyword: clean,
        filter: { type: [2] }
      })
    })
    return (resp.data ?? [])
      .filter((item): item is NonNullable<typeof item> & { id: number } => Boolean(item.id))
      .map((item) => {
        const originalTitle = item.name?.trim() || ''
        const title = item.name_cn?.trim() || originalTitle || `#${item.id}`
        const airDate = item.date ?? ''
        return {
          subjectId: item.id,
          title,
          originalTitle,
          posterUrl: pickPoster(item.images),
          weekday: parseWeekdayFromDate(airDate, 5),
          airDate,
          totalEp: item.eps && item.eps > 0 ? item.eps : 12,
          score: normalizeScore(item.rating?.score ?? item.score),
          rank: normalizeRank(item.rating?.rank ?? item.rank),
          summary: item.summary ?? ''
        }
      })
  } catch {
    const encoded = encodeURIComponent(clean)
    const resp = await fetchJson<RawLegacySearchResp>(
      `/search/subject/${encoded}?type=2&responseGroup=small&max_results=12`,
      { headers: buildHeaders(token) }
    )
    return (resp.list ?? [])
      .filter((item): item is NonNullable<typeof item> & { id: number } => Boolean(item.id))
      .map((item) => {
        const originalTitle = item.name?.trim() || ''
        const title = item.name_cn?.trim() || originalTitle || `#${item.id}`
        const airDate = item.air_date ?? ''
        return {
          subjectId: item.id,
          title,
          originalTitle,
          posterUrl: pickPoster(item.images),
          weekday: parseWeekdayFromDate(airDate, 5),
          airDate,
          totalEp: item.eps && item.eps > 0 ? item.eps : 12,
          score: normalizeScore(item.rating?.score),
          rank: normalizeRank(item.rating?.rank ?? item.rank),
          summary: item.summary ?? ''
        }
      })
  }
}

type RawSubjectDetail = {
  id: number
  name?: string
  name_cn?: string
  date?: string
  eps?: number
  total_episodes?: number
  score?: number
  rank?: number
  rating?: { score?: number; rank?: number }
  images?: Record<string, string>
}

export async function fetchSubjectDetail(
  subjectId: number,
  token?: string | null
): Promise<BangumiCandidate> {
  const detail = await fetchJson<RawSubjectDetail>(`/v0/subjects/${subjectId}`, {
    headers: buildHeaders(token)
  })
  const originalTitle = detail.name?.trim() || ''
  const title = detail.name_cn?.trim() || originalTitle || `#${detail.id}`
  const airDate = detail.date ?? ''
  return {
    subjectId: detail.id,
    title,
    originalTitle,
    posterUrl: pickPoster(detail.images),
    weekday: parseWeekdayFromDate(airDate, 5),
    airDate,
    totalEp: detail.total_episodes || detail.eps || 12,
    score: normalizeScore(detail.rating?.score ?? detail.score),
    rank: normalizeRank(detail.rating?.rank ?? detail.rank)
  }
}

type RawEpisodesResp = {
  data?: Array<{
    id: number
    sort?: number
    ep?: number
    airdate?: string
    type?: number
  }>
}

/**
 * 拉取条目本篇章节列表，并统计截止今日已播出的集数。
 */
export async function fetchAiredEpisodeCount(
  subjectId: number,
  token?: string | null,
  todayStr: string = dayjs().format('YYYY-MM-DD'),
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<{ airedCount: number; episodes: BangumiEpisode[] }> {
  const resp = await fetchJson<RawEpisodesResp>(
    `/v0/episodes?subject_id=${subjectId}&type=0&limit=100`,
    { headers: buildHeaders(token) },
    timeoutMs
  )
  const episodes: BangumiEpisode[] = (resp.data ?? []).map((e) => ({
    id: e.id,
    sort: e.sort ?? e.ep ?? 0,
    ep: e.ep ?? e.sort ?? 0,
    airdate: e.airdate ?? '',
    type: e.type ?? 0
  }))
  const airedCount = episodes.filter((e) => e.airdate && e.airdate <= todayStr).length
  return { airedCount, episodes }
}

type RawMeResp = {
  username?: string
  id?: number
}

type RawCollectionsResp = {
  total?: number
  data?: Array<{
    subject_id: number
    ep_status?: number
    rate?: number
    subject?: {
      name?: string
      name_cn?: string
      date?: string
      eps?: number
      score?: number
      rank?: number
      images?: Record<string, string>
    }
  }>
}

function mapCollectionPage(
  resp: RawCollectionsResp,
  collectionStatus: AnimeCollectionStatus
): BangumiCollectionEntry[] {
  return (resp.data ?? []).map((entry) => {
    const sub = entry.subject
    const originalTitle = sub?.name?.trim() || ''
    const title = sub?.name_cn?.trim() || originalTitle || `#${entry.subject_id}`
    const airDate = sub?.date ?? ''
    return {
      subjectId: entry.subject_id,
      collectionStatus,
      title,
      originalTitle,
      posterUrl: pickPoster(sub?.images),
      weekday: parseWeekdayFromDate(airDate, 5),
      airDate,
      totalEp: sub?.eps && sub.eps > 0 ? sub.eps : 12,
      epStatus: entry.ep_status ?? 0,
      score: normalizeScore(sub?.score),
      rank: normalizeRank(sub?.rank),
      userRate: normalizeUserRate(entry.rate)
    }
  })
}

export type CollectionSyncFailure = {
  status: AnimeCollectionStatus
  error: string
}

export type SyncPageProgress = {
  status: AnimeCollectionStatus
  pageDone: number
  pageTotal: number
  fetchedCount: number
}

const SYNC_ORDER: AnimeCollectionStatus[] = ['watching', 'wish', 'on_hold', 'completed']

/**
 * 分页拉取用户在 Bangumi 的多类动画收藏（在看 / 想看 / 搁置 / 看过）。
 * - 按优先级逐类拉取，单类分页内部并发限流为 2，避免挤爆直连连接
 * - 每拉完一页触发 onProgress 更新进度条，每完成一类触发 onCategoryDone 流式落库刷新
 * - 单类超时/失败不影响其他已成功分类
 */
export async function fetchUserCollections(
  username: string,
  statuses: AnimeCollectionStatus[],
  token?: string | null,
  onCategoryDone?: (status: AnimeCollectionStatus, items: BangumiCollectionEntry[]) => void,
  onProgress?: (info: SyncPageProgress) => void
): Promise<{
  resolvedUsername: string
  items: BangumiCollectionEntry[]
  failedStatuses: CollectionSyncFailure[]
}> {
  let targetUser = username.trim()
  if (!targetUser && token?.trim()) {
    const me = await fetchJson<RawMeResp>('/v0/me', {
      headers: buildHeaders(token)
    })
    targetUser = me.username?.trim() || (me.id ? String(me.id) : '')
  }
  if (!targetUser) {
    throw new Error('请先填写 Bangumi 用户名或 Access Token')
  }

  const selected = new Set<AnimeCollectionStatus>(
    statuses.length > 0 ? statuses : SYNC_ORDER
  )
  const orderedStatuses = SYNC_ORDER.filter((s) => selected.has(s))

  const allItems: BangumiCollectionEntry[] = []
  const failedStatuses: CollectionSyncFailure[] = []

  for (const status of orderedStatuses) {
    try {
      const bgmType = STATUS_TO_BGM_TYPE[status]
      const basePath = `/v0/users/${encodeURIComponent(targetUser)}/collections?subject_type=2&type=${bgmType}&limit=${PAGE_LIMIT}`
      onProgress?.({ status, pageDone: 0, pageTotal: 1, fetchedCount: 0 })
      const first = await fetchJson<RawCollectionsResp>(`${basePath}&offset=0`, {
        headers: buildHeaders(token)
      })
      const collected = mapCollectionPage(first, status)
      const total = first.total ?? collected.length
      const totalPages = Math.max(1, Math.min(MAX_PAGES_PER_STATUS, Math.ceil(total / PAGE_LIMIT)))
      let pageDone = 1
      onProgress?.({ status, pageDone, pageTotal: totalPages, fetchedCount: collected.length })

      if (totalPages > 1) {
        const restOffsets = Array.from({ length: totalPages - 1 }, (_, i) => (i + 1) * PAGE_LIMIT)
        let cursor = 0
        const worker = async (): Promise<void> => {
          while (cursor < restOffsets.length) {
            const offset = restOffsets[cursor++]
            try {
              const page = await fetchJson<RawCollectionsResp>(`${basePath}&offset=${offset}`, {
                headers: buildHeaders(token)
              })
              collected.push(...mapCollectionPage(page, status))
            } catch {
              // 忽略单页超时，保留已成功获取的分页
            } finally {
              pageDone += 1
              onProgress?.({
                status,
                pageDone,
                pageTotal: totalPages,
                fetchedCount: collected.length
              })
            }
          }
        }
        await Promise.all(
          Array.from({ length: Math.min(PAGE_CONCURRENCY, restOffsets.length) }, () => worker())
        )
      }

      allItems.push(...collected)
      onCategoryDone?.(status, collected)
    } catch (err) {
      failedStatuses.push({
        status,
        error: err instanceof Error ? err.message : String(err)
      })
      onProgress?.({ status, pageDone: 1, pageTotal: 1, fetchedCount: 0 })
    }
  }

  return { resolvedUsername: targetUser, items: allItems, failedStatuses }
}

/**
 * 兼容旧调用：仅拉取「在看」列表。
 */
export async function fetchUserWatching(
  username: string,
  token?: string | null
): Promise<{ resolvedUsername: string; items: BangumiWatchingEntry[] }> {
  return fetchUserCollections(username, ['watching'], token)
}

/**
 * 在 Bangumi 上修改指定条目的收藏分类（想看 / 看过 / 在看 / 搁置）。
 */
export async function updateCollectionStatusOnBangumi(
  subjectId: number,
  status: AnimeCollectionStatus,
  token: string
): Promise<boolean> {
  const cleanToken = token.trim()
  if (!cleanToken) return false
  const res = await fetchWithFallback(`/v0/users/-/collections/${subjectId}`, {
    method: 'POST',
    headers: buildHeaders(cleanToken, true),
    body: JSON.stringify({ type: STATUS_TO_BGM_TYPE[status] })
  })
  if (!res.ok) {
    throw new Error(`Bangumi 状态写回失败 HTTP ${res.status}`)
  }
  return true
}

/**
 * 在 Bangumi 上将指定本篇话数标记为「看过」（type = 2）。
 */
export async function markEpisodeWatchedOnBangumi(
  subjectId: number,
  episodeSort: number,
  token: string
): Promise<boolean> {
  const cleanToken = token.trim()
  if (!cleanToken) return false
  const { episodes } = await fetchAiredEpisodeCount(subjectId, cleanToken)
  const target = episodes.find((e) => e.sort === episodeSort || e.ep === episodeSort)
  if (!target) return false

  const res = await fetchWithFallback(`/v0/users/-/collections/-/episodes/${target.id}`, {
    method: 'PUT',
    headers: buildHeaders(cleanToken, true),
    body: JSON.stringify({ type: 2 })
  })
  if (!res.ok) {
    throw new Error(`Bangumi 写回失败 HTTP ${res.status}`)
  }
  return true
}

/**
 * 规范化 Bangumi 站内跳转路径，拦截完整 URL 或协议相对路径，避免开放重定向。
 */
export function normalizeBangumiWebPath(rawPath?: string): string {
  const trimmed = (rawPath ?? '').trim()
  if (!trimmed) return '/'
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return '/'
  if (trimmed.startsWith('//')) {
    const collapsed = trimmed.replace(/^\/+/, '')
    return collapsed ? `/${collapsed}` : '/'
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/**
 * 解析 Bangumi 网页跳转地址：优先探测官方域名，超时/网络故障/5xx 时回退自建反代。
 */
export async function resolveBangumiWebUrl(
  rawPath?: string,
  timeoutMs = 2500
): Promise<{ url: string; viaProxy: boolean }> {
  const path = normalizeBangumiWebPath(rawPath)
  try {
    const res = await httpFetch(`${BGM_WEB_OFFICIAL_BASE}/img/favicon.ico`, {
      method: 'GET',
      headers: { 'User-Agent': BGM_USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs)
    })
    void res.body?.cancel?.()
    if (res.status >= 200 && res.status < 500) {
      return { url: `${BGM_WEB_OFFICIAL_BASE}${path}`, viaProxy: false }
    }
  } catch {
    // 探测异常或超时，回退到自建反代
  }
  const proxyBase = getPublicEndpoints().bangumiWebProxyBase
  if (proxyBase) {
    return { url: `${proxyBase}${path}`, viaProxy: true }
  }
  return { url: `${BGM_WEB_OFFICIAL_BASE}${path}`, viaProxy: false }
}
