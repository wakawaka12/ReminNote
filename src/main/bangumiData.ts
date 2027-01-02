import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  BGM_RAW_SCHEDULE_ENDPOINTS,
  buildScheduleMapFromRawBangumiData,
  extractIsoFromBangumiDataItem,
  getBangumiScheduleEndpoints,
  lookupAnimeScheduleSlot,
  parseBroadcastIsoToLocalSlot,
  type RawBangumiDataItem
} from '../shared/bangumiSchedule'
import type { HttpFetcher } from './bangumi'

export {
  BGM_RAW_SCHEDULE_ENDPOINTS,
  buildScheduleMapFromRawBangumiData,
  extractIsoFromBangumiDataItem,
  lookupAnimeScheduleSlot,
  parseBroadcastIsoToLocalSlot,
  type RawBangumiDataItem
}

const BGM_USER_AGENT = 'wakawaka12/ReminNote/2.5.0 (https://github.com/wakawaka12/ReminNote)'
const DEFAULT_TTL_MS = 12 * 3600 * 1000
const SLIM_TIMEOUT_MS = 15_000
const RAW_TIMEOUT_MS = 20_000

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
