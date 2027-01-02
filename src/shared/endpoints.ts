import { isLocalOrLanHost } from './sync'

/**
 * 公共可选反代端点配置。
 * 公开版默认全部为 null（100% 走 Bangumi / bangumi-data 官方直连）。
 * 个人自建反代可通过运行时 <dataDir>/endpoints.json 或移动端设置注入，不写入公开源码。
 */
export type PublicEndpointsConfig = {
  bangumiApiProxyBase: string | null
  bangumiWebProxyBase: string | null
  bangumiImgProxyPrefix: string | null
  bangumiScheduleMapUrl: string | null
}

const DEFAULT_ENDPOINTS: PublicEndpointsConfig = {
  bangumiApiProxyBase: null,
  bangumiWebProxyBase: null,
  bangumiImgProxyPrefix: null,
  bangumiScheduleMapUrl: null
}

let currentEndpoints: PublicEndpointsConfig = { ...DEFAULT_ENDPOINTS }

export function normalizeHttpBaseUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (parsed.protocol === 'http:' && !isLocalOrLanHost(parsed.hostname)) return null
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function getPublicEndpoints(): PublicEndpointsConfig {
  return currentEndpoints
}

export function configurePublicEndpoints(partial: Partial<PublicEndpointsConfig>): void {
  currentEndpoints = {
    bangumiApiProxyBase:
      partial.bangumiApiProxyBase !== undefined
        ? normalizeHttpBaseUrl(partial.bangumiApiProxyBase)
        : currentEndpoints.bangumiApiProxyBase,
    bangumiWebProxyBase:
      partial.bangumiWebProxyBase !== undefined
        ? normalizeHttpBaseUrl(partial.bangumiWebProxyBase)
        : currentEndpoints.bangumiWebProxyBase,
    bangumiImgProxyPrefix:
      partial.bangumiImgProxyPrefix !== undefined
        ? normalizeHttpBaseUrl(partial.bangumiImgProxyPrefix)
        : currentEndpoints.bangumiImgProxyPrefix,
    bangumiScheduleMapUrl:
      partial.bangumiScheduleMapUrl !== undefined
        ? normalizeHttpBaseUrl(partial.bangumiScheduleMapUrl)
        : currentEndpoints.bangumiScheduleMapUrl
  }
}

export function resetPublicEndpoints(): void {
  currentEndpoints = { ...DEFAULT_ENDPOINTS }
}

export function getEndpointHostname(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}
