import { configurePublicEndpoints, type PublicEndpointsConfig } from '@shared/endpoints'

const STORAGE_KEY = 'rn_custom_endpoints'

function getBuildDefaults(): PublicEndpointsConfig {
  return {
    bangumiApiProxyBase: import.meta.env.VITE_BGM_API_PROXY || null,
    bangumiWebProxyBase: import.meta.env.VITE_BGM_WEB_PROXY || null,
    bangumiImgProxyPrefix: import.meta.env.VITE_BGM_IMG_PROXY || null,
    bangumiScheduleMapUrl: import.meta.env.VITE_BGM_SCHEDULE_MAP || null
  }
}

export function getStoredCustomEndpoints(): Partial<PublicEndpointsConfig> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Partial<PublicEndpointsConfig> = {}
    if (typeof parsed.bangumiApiProxyBase === 'string' && parsed.bangumiApiProxyBase.trim()) {
      out.bangumiApiProxyBase = parsed.bangumiApiProxyBase.trim()
    }
    if (typeof parsed.bangumiWebProxyBase === 'string' && parsed.bangumiWebProxyBase.trim()) {
      out.bangumiWebProxyBase = parsed.bangumiWebProxyBase.trim()
    }
    if (typeof parsed.bangumiImgProxyPrefix === 'string' && parsed.bangumiImgProxyPrefix.trim()) {
      out.bangumiImgProxyPrefix = parsed.bangumiImgProxyPrefix.trim()
    }
    if (typeof parsed.bangumiScheduleMapUrl === 'string' && parsed.bangumiScheduleMapUrl.trim()) {
      out.bangumiScheduleMapUrl = parsed.bangumiScheduleMapUrl.trim()
    }
    return out
  } catch {
    return {}
  }
}

export function hasCustomEndpointsOverride(): boolean {
  const obj = getStoredCustomEndpoints()
  return Boolean(
    obj.bangumiApiProxyBase ||
      obj.bangumiWebProxyBase ||
      obj.bangumiImgProxyPrefix ||
      obj.bangumiScheduleMapUrl
  )
}

function applyEffectiveEndpoints(override: Partial<PublicEndpointsConfig>): void {
  const defaults = getBuildDefaults()
  configurePublicEndpoints({
    bangumiApiProxyBase: override.bangumiApiProxyBase?.trim() || defaults.bangumiApiProxyBase,
    bangumiWebProxyBase: override.bangumiWebProxyBase?.trim() || defaults.bangumiWebProxyBase,
    bangumiImgProxyPrefix: override.bangumiImgProxyPrefix?.trim() || defaults.bangumiImgProxyPrefix,
    bangumiScheduleMapUrl: override.bangumiScheduleMapUrl?.trim() || defaults.bangumiScheduleMapUrl
  })
}

/**
 * 启动时初始化移动端 Bangumi 端点配置：
 * 优先级：用户运行时自定义覆盖 > 构建期环境变量 > null（官方直连）。
 */
export function initMobileEndpoints(): void {
  applyEffectiveEndpoints(getStoredCustomEndpoints())
}

export function saveCustomEndpoints(next: Partial<PublicEndpointsConfig>): void {
  const clean: Partial<PublicEndpointsConfig> = {
    bangumiApiProxyBase: next.bangumiApiProxyBase?.trim() || undefined,
    bangumiWebProxyBase: next.bangumiWebProxyBase?.trim() || undefined,
    bangumiImgProxyPrefix: next.bangumiImgProxyPrefix?.trim() || undefined,
    bangumiScheduleMapUrl: next.bangumiScheduleMapUrl?.trim() || undefined
  }
  const hasAny = Boolean(
    clean.bangumiApiProxyBase ||
      clean.bangumiWebProxyBase ||
      clean.bangumiImgProxyPrefix ||
      clean.bangumiScheduleMapUrl
  )
  try {
    if (hasAny) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // 忽略受限环境写入异常
  }
  applyEffectiveEndpoints(clean)
}

export function clearCustomEndpoints(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 忽略
  }
  applyEffectiveEndpoints({})
}
