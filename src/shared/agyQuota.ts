import type { AgyQuotaBucket } from './types'

export type AgyQuotaAlertPrefs = {
  lowThresholdPct: number
  notifyLow: boolean
  notifyReset: boolean
  notifyUrgent: boolean
}

export type AgyQuotaAlertEvent = {
  kind: 'low' | 'reset'
  bucket: AgyQuotaBucket
  title: string
  sub: string
  urgent: boolean
}

type RawBucket = {
  id?: unknown
  name?: unknown
  window?: unknown
  remaining_fraction?: unknown
  reset_time?: unknown
}

type RawGroup = {
  name?: unknown
  buckets?: unknown
}

type RawUsagePayload = {
  status?: unknown
  command?: {
    data?: {
      groups?: unknown
    }
  }
  data?: {
    groups?: unknown
  }
}

const MAX_KEY_HISTORY = 50

function normalizeGroupShort(groupName: string): string {
  const lower = groupName.toLowerCase()
  if (lower.includes('gemini')) return 'Gemini'
  if (lower.includes('claude') || lower.includes('gpt')) return 'Claude / GPT'
  return groupName
}

function normalizeWindowLabel(windowName: string): string {
  if (windowName === '5h') return '5h'
  if (windowName === 'weekly') return '周限'
  return windowName
}

function windowSortOrder(windowName: string): number {
  if (windowName === '5h') return 0
  if (windowName === 'weekly') return 1
  return 2
}

function clampFraction(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.max(0, Math.min(1, num))
}

function appendUniqueKey(list: string[], key: string): string[] {
  const next = list.includes(key) ? list : [...list, key]
  return next.length > MAX_KEY_HISTORY ? next.slice(next.length - MAX_KEY_HISTORY) : next
}

/**
 * 解析 `agy usage --json` 输出为统一的额度档位数组。
 * 兼容 CLI 在 JSON 前后打印的非 JSON 提示行。
 */
export function parseAgyUsageJson(stdout: string): AgyQuotaBucket[] {
  const start = stdout.indexOf('{')
  const end = stdout.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) {
    throw new Error('未在 agy 输出中找到有效 JSON')
  }

  let parsed: RawUsagePayload
  try {
    parsed = JSON.parse(stdout.slice(start, end + 1)) as RawUsagePayload
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`解析 agy usage JSON 失败：${msg}`)
  }

  if (parsed.status !== undefined && parsed.status !== 'SUCCESS') {
    throw new Error(`agy usage 返回异常状态：${String(parsed.status)}`)
  }

  const groups = parsed.command?.data?.groups ?? parsed.data?.groups
  if (!Array.isArray(groups)) {
    throw new Error('agy usage JSON 缺少 groups 字段')
  }

  const result: AgyQuotaBucket[] = []
  for (const rawGroup of groups as RawGroup[]) {
    const groupName =
      typeof rawGroup?.name === 'string' && rawGroup.name.trim() ? rawGroup.name.trim() : 'Unknown'
    const groupShort = normalizeGroupShort(groupName)
    const rawBuckets = Array.isArray(rawGroup?.buckets) ? (rawGroup.buckets as RawBucket[]) : []
    const mapped: AgyQuotaBucket[] = []

    for (const raw of rawBuckets) {
      if (typeof raw?.id !== 'string' || !raw.id.trim()) continue
      const window = typeof raw.window === 'string' && raw.window.trim() ? raw.window.trim() : 'unknown'
      const remainingFraction = clampFraction(raw.remaining_fraction)
      const resetTime =
        typeof raw.reset_time === 'string' && raw.reset_time.trim() ? raw.reset_time.trim() : null

      mapped.push({
        id: raw.id.trim(),
        groupName,
        groupShort,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : raw.id.trim(),
        window,
        windowLabel: normalizeWindowLabel(window),
        remainingFraction,
        remainingPct: Math.round(remainingFraction * 100),
        resetTime
      })
    }

    // 组内保持 5h 在前、weekly 在后，便于紧凑面板与卡片对比
    mapped.sort((a, b) => windowSortOrder(a.window) - windowSortOrder(b.window))
    result.push(...mapped)
  }

  return result
}

export function formatQuotaCountdown(resetTime: string | null, nowMs = Date.now()): string {
  if (!resetTime) return '满额'
  const targetMs = Date.parse(resetTime)
  if (!Number.isFinite(targetMs)) return '未知'
  const diffMs = targetMs - nowMs
  if (diffMs <= 0) return '即将重置'

  const totalMinutes = Math.floor(diffMs / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = hours % 24
    return `${days}天${remHours}h 后重置`
  }
  if (hours >= 1) {
    return `${hours}h${minutes}m 后重置`
  }
  return `${Math.max(1, minutes)}分钟后重置`
}

export function formatQuotaResetLocal(resetTime: string | null): string {
  if (!resetTime) return ''
  const targetMs = Date.parse(resetTime)
  if (!Number.isFinite(targetMs)) return ''
  const d = new Date(targetMs)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

/**
 * 对比前后快照生成低额度与重置恢复提醒，按周期 key 去重避免重复轰炸。
 */
export function evaluateQuotaAlerts(
  prevBuckets: AgyQuotaBucket[],
  nextBuckets: AgyQuotaBucket[],
  prefs: AgyQuotaAlertPrefs,
  notifiedLowKeys: string[],
  notifiedResetKeys: string[],
  nowMs = Date.now()
): {
  alerts: AgyQuotaAlertEvent[]
  nextNotifiedLowKeys: string[]
  nextNotifiedResetKeys: string[]
} {
  const alerts: AgyQuotaAlertEvent[] = []
  let nextLow = [...notifiedLowKeys]
  let nextReset = [...notifiedResetKeys]
  const prevMap = new Map(prevBuckets.map((b) => [b.id, b]))

  for (const bucket of nextBuckets) {
    // 额度明显回升后清理该档位的旧低额度去重记录，避免下次周期再降时被误拦截
    if (bucket.remainingPct > prefs.lowThresholdPct + 10) {
      const prefix = `${bucket.id}::`
      nextLow = nextLow.filter((k) => !k.startsWith(prefix))
    }

    if (prefs.notifyLow && bucket.remainingPct <= prefs.lowThresholdPct) {
      const lowKey = `${bucket.id}::${bucket.resetTime ?? 'no-reset'}`
      if (!nextLow.includes(lowKey)) {
        nextLow = appendUniqueKey(nextLow, lowKey)
        const countdown = formatQuotaCountdown(bucket.resetTime, nowMs)
        const localTime = formatQuotaResetLocal(bucket.resetTime)
        alerts.push({
          kind: 'low',
          bucket,
          title: `${bucket.groupShort} ${bucket.windowLabel}额度偏低（剩 ${bucket.remainingPct}%）`,
          sub: bucket.resetTime ? `${countdown}（${localTime}）` : '请留意模型切换',
          urgent: prefs.notifyUrgent
        })
      }
    }

    if (prefs.notifyReset) {
      const prev = prevMap.get(bucket.id)
      if (!prev) continue
      const wasConsumed =
        prev.remainingPct <= 85 || (prev.resetTime !== null && prev.remainingPct < 95)
      const nowRecovered =
        bucket.remainingPct >= 95 &&
        (bucket.remainingPct - prev.remainingPct >= 10 || bucket.resetTime !== prev.resetTime)
      if (wasConsumed && nowRecovered) {
        const resetKey = `${bucket.id}::reset::${prev.resetTime ?? 'prev'}->${bucket.resetTime ?? 'full'}`
        if (!nextReset.includes(resetKey)) {
          nextReset = appendUniqueKey(nextReset, resetKey)
          alerts.push({
            kind: 'reset',
            bucket,
            title: `${bucket.groupShort} ${bucket.windowLabel}额度已重置`,
            sub: `当前剩余 ${bucket.remainingPct}%，可以继续使用`,
            urgent: prefs.notifyUrgent
          })
        }
      }
    }
  }

  return {
    alerts,
    nextNotifiedLowKeys: nextLow.slice(-MAX_KEY_HISTORY),
    nextNotifiedResetKeys: nextReset.slice(-MAX_KEY_HISTORY)
  }
}

/**
 * 找出在 Antigravity 关闭状态下已经到达 reset_time (+宽限期) 的非满额档位，
 * 供主进程仅触发一次重置核验，避免无效周期轮询。
 */
export function findDueResetBuckets(
  buckets: AgyQuotaBucket[],
  nowMs: number,
  checkedResetKeys: string[],
  graceMs = 15_000
): AgyQuotaBucket[] {
  return buckets.filter((b) => {
    if (b.remainingPct >= 100 || !b.resetTime) return false
    const targetMs = Date.parse(b.resetTime)
    if (!Number.isFinite(targetMs)) return false
    if (nowMs < targetMs + graceMs) return false
    const key = `${b.id}::${b.resetTime}`
    return !checkedResetKeys.includes(key)
  })
}
