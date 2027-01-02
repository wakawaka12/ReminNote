import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { getPublicEndpoints } from '../shared/endpoints'
import type { HttpFetcher } from './bangumi'

const BGM_USER_AGENT = 'wakawaka12/ReminNote/2.5.0 (https://github.com/wakawaka12/ReminNote)'
// 默认直接走 bangumi-data 原始 CDN JSON；若运行时配置了可选精简映射接口则优先走该地址
export const BGM_RAW_SCHEDULE_ENDPOINTS = [
  'https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json',
  'https://unpkg.com/bangumi-data@0.3/dist/data.json'
] as const

function getBangumiScheduleEndpoints(): Array<{ url: string; isSlim: boolean }> {
  const slim = getPublicEndpoints().bangumiScheduleMapUrl
  const list: Array<{ url: string; isSlim: boolean }> = []
  if (slim) list.push({ url: slim, isSlim: true })
  for (const url of BGM_RAW_SCHEDULE_ENDPOINTS) {
    list.push({ url, isSlim: false })
  }
  return list
}

const DEFAULT_TTL_MS = 12 * 3600 * 1000
const SLIM_TIMEOUT_MS = 15_000
const RAW_TIMEOUT_MS = 20_000
const ISO_TIME_RE = /T\d{2}:\d{2}/
const BROADCAST_RE = /^R\/([^/]+)\//

export type RawBangumiDataItem = {
  begin?: string
  broadcast?: string
  sites?: Array<{ site?: string; id?: string }>
}

type SlimSchedulePayload = {
  updatedAt?: number
  count?: number
  map?: Record<string, string>
}

let scheduleFetch: HttpFetcher = (url, init) => globalThis.fetch(url, init)
let memCache: { updatedAt: number; map: Record<string, string> } | null = null
let inflight: Promise<Record<string, string>> | null = null

export function setBangumiDataFetcher(fetcher: HttpFetcher): void {
  scheduleFetch = fetcher
}

export function resetBangumiDataCacheForTest(): void {
  memCache = null
  inflight = null
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * 从 bangumi-data 单条记录中提取带时分秒的 ISO 时间字符串（优先 broadcast 规则）。
 */
export function extractIsoFromBangumiDataItem(item: RawBangumiDataItem): string | null {
  const bcMatch = typeof item.broadcast === 'string' ? item.broadcast.match(BROADCAST_RE) : null
  const candidate = bcMatch ? bcMatch[1] : typeof item.begin === 'string' ? item.begin : ''
  if (!candidate || !ISO_TIME_RE.test(candidate)) return null
  if (!Number.isFinite(Date.parse(candidate))) return null
  return candidate
}

/**
 * 将 bangumi-data 原始 data.json 转换为 { [bgmSubjectId]: iso } 精简映射表。
 */
export function buildScheduleMapFromRawBangumiData(raw: unknown): Record<string, string> {
  const items =
    raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
      ? ((raw as { items: RawBangumiDataItem[] }).items ?? [])
      : []
  const map: Record<string, string> = {}
  for (const item of items) {
    const sites = Array.isArray(item?.sites) ? item.sites : []
    const bgmSite = sites.find((s) => s && s.site === 'bangumi' && typeof s.id === 'string' && s.id.trim())
    if (!bgmSite?.id) continue
    const iso = extractIsoFromBangumiDataItem(item)
    if (!iso) continue
    map[bgmSite.id.trim()] = iso
  }
  return map
}

/**
 * 将 ISO 放送时间转换为本地时区的星期几（0=周日..6=周六）与 HH:mm。
 */
export function parseBroadcastIsoToLocalSlot(
  iso: string
): { weekday: number; airTime: string } | null {
  if (!iso || !ISO_TIME_RE.test(iso)) return null
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const d = new Date(ms)
  return {
    weekday: d.getDay(),
    airTime: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  }
}

export function lookupAnimeScheduleSlot(
  map: Record<string, string>,
  subjectId: number
): { weekday: number; airTime: string } | null {
  const iso = map[String(subjectId)]
  if (!iso) return null
  return parseBroadcastIsoToLocalSlot(iso)
}

function readDiskCache(
  cacheFilePath?: string
): { updatedAt: number; map: Record<string, string> } | null {
  if (!cacheFilePath || !existsSync(cacheFilePath)) return null
  try {
    const parsed = JSON.parse(readFileSync(cacheFilePath, 'utf8')) as SlimSchedulePayload
    if (
      parsed &&
      typeof parsed.updatedAt === 'number' &&
      parsed.map &&
      typeof parsed.map === 'object'
    ) {
      return { updatedAt: parsed.updatedAt, map: parsed.map }
    }
  } catch {
    // 缓存文件损坏时忽略并重新拉取
  }
  return null
}

function writeDiskCache(
  cacheFilePath: string | undefined,
  payload: { updatedAt: number; map: Record<string, string> }
): void {
  if (!cacheFilePath) return
  try {
    mkdirSync(dirname(cacheFilePath), { recursive: true })
    writeFileSync(cacheFilePath, JSON.stringify(payload), 'utf8')
  } catch {
    // 写盘失败不影响内存使用
  }
}

async function fetchRemoteScheduleMap(): Promise<Record<string, string>> {
  let lastErr: unknown = null
  const endpoints = getBangumiScheduleEndpoints()
  for (let i = 0; i < endpoints.length; i++) {
    const { url, isSlim } = endpoints[i]
    try {
      const res = await scheduleFetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': BGM_USER_AGENT,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(isSlim ? SLIM_TIMEOUT_MS : RAW_TIMEOUT_MS)
      })
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`)
        continue
      }
      const data = await res.json()
      if (isSlim) {
        const slim = data as SlimSchedulePayload
        if (slim && slim.map && typeof slim.map === 'object') {
          return slim.map
        }
        lastErr = new Error('Invalid slim schedule-map payload')
        continue
      }
      const built = buildScheduleMapFromRawBangumiData(data)
      if (Object.keys(built).length > 0) return built
      lastErr = new Error('Empty bangumi-data items')
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr ?? new Error('Failed to load bangumi-data schedule map')
}

/**
 * 获取 { [bgmSubjectId]: iso } 放送时刻表（内存缓存 + 磁盘缓存 + 并发合并 + 失败降级不抛错）。
 */
export async function getBangumiScheduleMap(options?: {
  cacheFilePath?: string
  forceRefresh?: boolean
  ttlMs?: number
}): Promise<Record<string, string>> {
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS
  const now = Date.now()
  if (!options?.forceRefresh && memCache && now - memCache.updatedAt < ttlMs) {
    return memCache.map
  }

  const disk = readDiskCache(options?.cacheFilePath)
  if (!options?.forceRefresh && disk && now - disk.updatedAt < ttlMs) {
    memCache = disk
    return disk.map
  }

  const staleMap = memCache?.map ?? disk?.map ?? {}

  if (!inflight) {
    inflight = fetchRemoteScheduleMap()
      .then((map) => {
        const entry = { updatedAt: Date.now(), map }
        memCache = entry
        writeDiskCache(options?.cacheFilePath, entry)
        return map
      })
      .catch(() => staleMap)
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}
