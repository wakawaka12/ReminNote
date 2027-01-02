import { getPublicEndpoints } from './endpoints'

/**
 * 默认直接走 bangumi-data 原始 CDN JSON；若运行时配置了可选精简映射接口则优先走该地址。
 */
export const BGM_RAW_SCHEDULE_ENDPOINTS = [
  'https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json',
  'https://unpkg.com/bangumi-data@0.3/dist/data.json'
] as const

const ISO_TIME_RE = /T\d{2}:\d{2}/
const BROADCAST_RE = /^R\/([^/]+)\//

export type RawBangumiDataItem = {
  begin?: string
  broadcast?: string
  sites?: Array<{ site?: string; id?: string }>
}

export function getBangumiScheduleEndpoints(): Array<{ url: string; isSlim: boolean }> {
  const slim = getPublicEndpoints().bangumiScheduleMapUrl
  const list: Array<{ url: string; isSlim: boolean }> = []
  if (slim) list.push({ url: slim, isSlim: true })
  for (const url of BGM_RAW_SCHEDULE_ENDPOINTS) {
    list.push({ url, isSlim: false })
  }
  return list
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
    const bgmSite = sites.find(
      (s) => s && s.site === 'bangumi' && typeof s.id === 'string' && s.id.trim()
    )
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
