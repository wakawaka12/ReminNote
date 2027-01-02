import dayjs from 'dayjs'
import { inferAnimeMode, normalizePosterUrl } from '@shared/anime'
import { getPublicEndpoints } from '@shared/endpoints'
import type { AnimeCollectionStatus, AnimeItem, BangumiCandidate } from '@shared/types'
import { nativeHttpRequest, type NativeHttpRequest } from './nativeBridge'

export const BGM_WEB_BASE = 'https://bgm.tv'

export function getBgmWebBase(): string {
  return getPublicEndpoints().bangumiWebProxyBase || BGM_WEB_BASE
}

function getMobileBgmEndpoints(): string[] {
  const proxy = getPublicEndpoints().bangumiApiProxyBase
  return proxy ? [proxy, 'https://api.bgm.tv'] : ['https://api.bgm.tv']
}

const STATUS_TO_BGM_TYPE: Record<AnimeCollectionStatus, number> = {
  wish: 1,
  completed: 2,
  watching: 3,
  on_hold: 4
}

async function fetchBgmJson<T>(path: string, init?: RequestInit): Promise<T> {
  let lastErr: unknown
  const endpoints = getMobileBgmEndpoints()
  const headers: Record<string, string> = {
    'User-Agent': 'wakawaka12/ReminNote/2.5.0',
    Accept: 'application/json'
  }
  if (init?.headers) {
    const h = new Headers(init.headers)
    h.forEach((v, k) => {
      headers[k] = v
    })
  }
  const method = (init?.method || 'GET').toUpperCase() as NativeHttpRequest['method']
  const bodyText = typeof init?.body === 'string' ? init.body : undefined

  for (let i = 0; i < endpoints.length; i++) {
    const base = endpoints[i]
    const isLast = i === endpoints.length - 1
    try {
      const res = await nativeHttpRequest({
        url: `${base}${path}`,
        method,
        headers,
        bodyText,
        timeoutMs: 18_000,
        responseType: 'text'
      })
      if (res.status >= 500 && !isLast) {
        lastErr = new Error(`HTTP ${res.status}`)
        continue
      }
      if (!res.ok) {
        throw new Error(`Bangumi HTTP ${res.status}`)
      }
      return JSON.parse(res.text || '{}') as T
    } catch (err) {
      lastErr = err
      if (!isLast) continue
      throw err
    }
  }
  throw lastErr
}

function bgmWeekdayToLocal(id: number | undefined): number {
  if (id === 7) return 0
  if (typeof id === 'number' && id >= 1 && id <= 6) return id
  return 5
}

function pickPoster(images?: Record<string, string> | null): string | null {
  if (!images) return null
  return normalizePosterUrl(images.common || images.large || images.medium || images.small || null)
}

export async function fetchMobileBangumiCalendar(): Promise<BangumiCandidate[]> {
  const days = await fetchBgmJson<
    Array<{
      weekday?: { id?: number }
      items?: Array<{
        id?: number
        name?: string
        name_cn?: string
        air_date?: string
        eps?: number
        rating?: { score?: number; rank?: number }
        images?: Record<string, string>
        summary?: string
      }>
    }>
  >('/calendar')

  const out: BangumiCandidate[] = []
  for (const day of days) {
    const weekday = bgmWeekdayToLocal(day.weekday?.id)
    for (const item of day.items ?? []) {
      if (!item.id) continue
      out.push({
        subjectId: item.id,
        title: (item.name_cn || item.name || '').trim() || `Subject ${item.id}`,
        originalTitle: item.name || '',
        posterUrl: pickPoster(item.images),
        weekday,
        airDate: item.air_date || '',
        totalEp: item.eps && item.eps > 0 ? item.eps : 12,
        score: typeof item.rating?.score === 'number' && item.rating.score > 0 ? Math.round(item.rating.score * 10) / 10 : null,
        rank: typeof item.rating?.rank === 'number' && item.rating.rank > 0 ? item.rating.rank : null,
        mode: 'airing',
        summary: item.summary || ''
      })
    }
  }
  return out
}

export async function searchMobileBangumi(keyword: string): Promise<BangumiCandidate[]> {
  const trimmed = keyword.trim()
  if (!trimmed) return []
  const data = await fetchBgmJson<{
    data?: Array<{
      id?: number
      name?: string
      name_cn?: string
      date?: string
      eps?: number
      rating?: { score?: number; rank?: number }
      images?: Record<string, string>
      summary?: string
    }>
  }>('/v0/search/subjects?limit=20', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      keyword: trimmed,
      filter: { type: [2] }
    })
  })

  return (data.data ?? [])
    .filter((i) => typeof i.id === 'number' && i.id > 0)
    .map((item) => {
      const airDate = item.date || ''
      const d = dayjs(airDate)
      return {
        subjectId: item.id!,
        title: (item.name_cn || item.name || '').trim() || `Subject ${item.id}`,
        originalTitle: item.name || '',
        posterUrl: pickPoster(item.images),
        weekday: d.isValid() ? d.day() : 5,
        airDate,
        totalEp: item.eps && item.eps > 0 ? item.eps : 12,
        score: typeof item.rating?.score === 'number' && item.rating.score > 0 ? Math.round(item.rating.score * 10) / 10 : null,
        rank: typeof item.rating?.rank === 'number' && item.rating.rank > 0 ? item.rating.rank : null,
        mode: inferAnimeMode({ airDate, totalEp: item.eps }),
        summary: item.summary || ''
      }
    })
}

export async function syncMobileBangumiCollections(
  username: string,
  token: string,
  syncTypes: AnimeCollectionStatus[],
  existingList: AnimeItem[]
): Promise<AnimeItem[]> {
  const user = username.trim()
  if (!user) throw new Error('请先在设置中填写 Bangumi 用户名')

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`

  const existingById = new Map<number, AnimeItem>()
  for (const a of existingList) {
    if (a.bgmSubjectId) existingById.set(a.bgmSubjectId, a)
  }

  let calendarIds = new Set<number>()
  try {
    const cal = await fetchMobileBangumiCalendar()
    calendarIds = new Set(cal.map((c) => c.subjectId))
  } catch {
    // 放送表失败不中断同步
  }

  const now = Date.now()
  const merged: AnimeItem[] = []
  for (const status of syncTypes) {
    const typeCode = STATUS_TO_BGM_TYPE[status]
    let offset = 0
    for (let page = 0; page < 5; page++) {
      const res = await fetchBgmJson<{
        total?: number
        data?: Array<{
          subject_id?: number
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
      }>(`/v0/users/${encodeURIComponent(user)}/collections?subject_type=2&type=${typeCode}&limit=50&offset=${offset}`, {
        headers
      })
      const items = res.data ?? []
      for (const entry of items) {
        const subjectId = entry.subject_id
        if (!subjectId) continue
        const sub = entry.subject
        const prev = existingById.get(subjectId)
        const airDate = sub?.date || prev?.airDate || ''
        const totalEp = sub?.eps && sub.eps > 0 ? sub.eps : prev?.totalEp || 12
        const epStatus = Math.max(0, entry.ep_status ?? 0)
        const watchedEp = status === 'completed' ? totalEp : Math.max(prev?.watchedEp ?? 0, epStatus)
        const mode = inferAnimeMode({
          inCalendar: calendarIds.has(subjectId),
          airDate,
          totalEp
        })
        const d = airDate ? dayjs(airDate) : null
        const resolvedMode: AnimeItem['mode'] = !prev
          ? mode
          : prev.mode === 'airing' && mode === 'backlog'
            ? 'backlog'
            : prev.mode === 'backlog' && calendarIds.has(subjectId)
              ? 'airing'
              : prev.mode
        merged.push({
          id: prev?.id ?? `bgm-${subjectId}`,
          bgmSubjectId: subjectId,
          title: (sub?.name_cn || sub?.name || prev?.title || `Subject ${subjectId}`).trim(),
          posterKey: prev?.posterKey ?? 'frieren',
          posterUrl: pickPoster(sub?.images) ?? prev?.posterUrl ?? null,
          mode: resolvedMode,
          collectionStatus: status,
          airDate,
          weekday: prev?.weekday ?? (d?.isValid() ? d.day() : 5),
          airTime: prev?.airTime ?? '23:00',
          subOffsetMin: prev?.subOffsetMin ?? 60,
          currentEp:
            resolvedMode === 'backlog'
              ? Math.max(prev?.currentEp ?? 1, watchedEp, totalEp)
              : Math.max(prev?.currentEp ?? 1, watchedEp),
          watchedEp,
          totalEp,
          score: typeof sub?.score === 'number' && sub.score > 0 ? Math.round(sub.score * 10) / 10 : prev?.score ?? null,
          rank: typeof sub?.rank === 'number' && sub.rank > 0 ? sub.rank : prev?.rank ?? null,
          userRate: typeof entry.rate === 'number' && entry.rate >= 1 && entry.rate <= 10 ? entry.rate : prev?.userRate ?? null,
          pinned: status === 'watching' ? Boolean(prev?.pinned) : false,
          updatedAt: now
        })
      }
      offset += items.length
      if (items.length < 50 || (typeof res.total === 'number' && offset >= res.total)) break
    }
  }
  return merged
}
