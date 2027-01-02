import { Capacitor, registerPlugin } from '@capacitor/core'
import { buildKazumiDeepLink } from '@shared/kazumiLink'

export type NativeAlarmPayload = {
  id: number
  triggerAt: number
  title: string
  body: string
  channel: 'urgent' | 'timed' | 'allday' | 'anime'
  urgent: boolean
  taskId?: string | null
  allDayWorkDate?: string | null
  canComplete: boolean
  canSnooze: boolean
  canMuteToday: boolean
}

export type WidgetTaskItem = {
  id: string
  title: string
  timeLabel: string
  urgent: boolean
  isAllDay: boolean
  isAnime?: boolean
}

export type WidgetSnapshot = {
  workDate: string
  dateLabel: string
  openCount: number
  overdueCount?: number
  nextHint: string
  tasks: WidgetTaskItem[]
  openTaskIds?: string[]
  updatedAt: number
}

export type NativeSyncConfig = {
  enabled: boolean
  mode: 'webdav' | 'server'
  serverUrl: string
  token: string
  deviceId: string
}

export type NativeHttpRequest = {
  url: string
  method: 'GET' | 'PUT' | 'POST' | 'MKCOL' | 'DELETE' | 'HEAD' | 'PROPFIND'
  headers?: Record<string, string>
  bodyText?: string
  bodyBase64?: string
  responseType?: 'text' | 'base64'
  timeoutMs?: number
}

export type NativeHttpResponse = {
  status: number
  ok: boolean
  text?: string
  bodyBase64?: string
  contentType?: string
  etag?: string
}

export type PendingNativeAction = {
  action: 'complete_task' | 'mute_allday'
  taskId?: string
  workDate?: string
  timestamp: number
}

export type PendingSharePayload = {
  text?: string
  subject?: string
  imageBase64?: string
  imageMime?: string
  fileName?: string
}

export type PermissionHealth = {
  notificationsGranted: boolean
  exactAlarmGranted: boolean
  batteryOptimizationIgnored: boolean
  sdkInt: number
  androidRelease?: string
  manufacturer: string
  model: string
}

interface ReminNoteNativePlugin {
  syncNativeState(opts: {
    alarmsJson: string
    widgetJson: string
    syncConfigJson: string
  }): Promise<{ ok: boolean }>
  drainPendingNativeActions(): Promise<{ actionsJson: string }>
  peekPendingNativeActions(): Promise<{ actionsJson: string }>
  ackPendingNativeActions(opts: { count: number }): Promise<{ ok: boolean }>
  consumePendingShare(): Promise<PendingSharePayload & { hasShare: boolean }>
  consumeOpenCaptureFlag(): Promise<{ openCapture: boolean }>
  consumeOpenTab(): Promise<{ tab: string }>
  saveSecret(opts: { key: string; value: string }): Promise<{ ok: boolean }>
  getSecrets(): Promise<{ secretsJson: string }>
  getPermissionHealth(): Promise<PermissionHealth>
  requestNotificationPermission(): Promise<{ granted: boolean }>
  openPermissionSettings(opts: {
    target: 'notifications' | 'exact_alarm' | 'battery' | 'autostart'
  }): Promise<{ opened: boolean }>
  fireTestNotification(): Promise<{ ok: boolean }>
  openKazumi(opts: {
    deepLink: string | null
    title: string
  }): Promise<{ launched: boolean; fallbackCopied?: boolean }>
  copyText(opts: { text: string }): Promise<{ ok: boolean }>
  httpRequest(opts: NativeHttpRequest): Promise<NativeHttpResponse>
}

const NativePlugin = registerPlugin<ReminNoteNativePlugin>('ReminNoteNative')

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export async function syncNativeState(
  alarms: NativeAlarmPayload[],
  widgetSnapshot: WidgetSnapshot,
  syncConfig: NativeSyncConfig
): Promise<void> {
  if (!isAndroidNative()) return
  try {
    await NativePlugin.syncNativeState({
      alarmsJson: JSON.stringify(alarms),
      widgetJson: JSON.stringify(widgetSnapshot),
      syncConfigJson: JSON.stringify(syncConfig)
    })
  } catch (err) {
    console.warn('[ReminNoteNative] syncNativeState failed:', err)
  }
}

export async function peekPendingNativeActions(): Promise<PendingNativeAction[]> {
  if (!isAndroidNative()) return []
  try {
    const res = await NativePlugin.peekPendingNativeActions()
    if (!res?.actionsJson) return []
    const parsed = JSON.parse(res.actionsJson)
    return Array.isArray(parsed) ? (parsed as PendingNativeAction[]) : []
  } catch {
    return []
  }
}

export async function ackPendingNativeActions(count: number): Promise<void> {
  if (!isAndroidNative() || count <= 0) return
  try {
    await NativePlugin.ackPendingNativeActions({ count })
  } catch {
    // 忽略确认异常，下次启动幂等重放
  }
}

export async function drainPendingNativeActions(): Promise<PendingNativeAction[]> {
  if (!isAndroidNative()) return []
  try {
    const res = await NativePlugin.drainPendingNativeActions()
    if (!res?.actionsJson) return []
    const parsed = JSON.parse(res.actionsJson)
    return Array.isArray(parsed) ? (parsed as PendingNativeAction[]) : []
  } catch {
    return []
  }
}

export async function consumePendingShare(): Promise<PendingSharePayload | null> {
  if (!isAndroidNative()) return null
  try {
    const res = await NativePlugin.consumePendingShare()
    if (!res?.hasShare) return null
    return {
      text: res.text || '',
      subject: res.subject || '',
      imageBase64: res.imageBase64 || undefined,
      imageMime: res.imageMime || undefined,
      fileName: res.fileName || undefined
    }
  } catch {
    return null
  }
}

export async function consumeOpenCaptureFlag(): Promise<boolean> {
  if (!isAndroidNative()) return false
  try {
    const res = await NativePlugin.consumeOpenCaptureFlag()
    return Boolean(res?.openCapture)
  } catch {
    return false
  }
}

export async function consumeOpenTab(): Promise<string | null> {
  if (!isAndroidNative()) return null
  try {
    const res = await NativePlugin.consumeOpenTab()
    return res?.tab ? res.tab : null
  } catch {
    return null
  }
}

export async function saveNativeSecret(key: string, value: string): Promise<boolean> {
  if (!isAndroidNative() || !key) return false
  try {
    const res = await NativePlugin.saveSecret({ key, value })
    return Boolean(res?.ok)
  } catch {
    return false
  }
}

export async function getNativeSecrets(): Promise<Record<string, string>> {
  if (!isAndroidNative()) return {}
  try {
    const res = await NativePlugin.getSecrets()
    if (!res?.secretsJson) return {}
    const parsed = JSON.parse(res.secretsJson)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export async function getPermissionHealth(): Promise<PermissionHealth> {
  if (!isAndroidNative()) {
    return {
      notificationsGranted: true,
      exactAlarmGranted: true,
      batteryOptimizationIgnored: true,
      sdkInt: 0,
      manufacturer: 'Web',
      model: 'Preview'
    }
  }
  return NativePlugin.getPermissionHealth()
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isAndroidNative()) return true
  const res = await NativePlugin.requestNotificationPermission()
  return Boolean(res?.granted)
}

export async function openPermissionSettings(
  target: 'notifications' | 'exact_alarm' | 'battery' | 'autostart'
): Promise<boolean> {
  if (!isAndroidNative()) return false
  const res = await NativePlugin.openPermissionSettings({ target })
  return Boolean(res?.opened)
}

export async function fireTestNotification(): Promise<boolean> {
  if (!isAndroidNative()) return false
  const res = await NativePlugin.fireTestNotification()
  return Boolean(res?.ok)
}

export async function launchKazumiOrFallback(input: {
  bgmSubjectId?: number | null
  title: string
}): Promise<{ launched: boolean; fallbackCopied: boolean }> {
  const deepLink = buildKazumiDeepLink({
    bgmSubjectId: input.bgmSubjectId,
    title: input.title
  })
  if (!isAndroidNative()) {
    return { launched: false, fallbackCopied: false }
  }
  const res = await NativePlugin.openKazumi({
    deepLink,
    title: input.title
  })
  return {
    launched: Boolean(res?.launched),
    fallbackCopied: Boolean(res?.fallbackCopied)
  }
}

export async function copyTextNative(text: string): Promise<void> {
  if (isAndroidNative()) {
    await NativePlugin.copyText({ text }).catch(() => undefined)
    return
  }
  await navigator.clipboard?.writeText(text).catch(() => undefined)
}

/**
 * 原生 HTTP 请求桥接：在 Android 真机走 OkHttp 绕过 WebView CORS（完整支持 WebDAV MKCOL/GET/PUT）。
 */
export async function nativeHttpRequest(req: NativeHttpRequest): Promise<NativeHttpResponse> {
  if (isAndroidNative()) {
    return NativePlugin.httpRequest(req)
  }

  let body: BodyInit | undefined
  if (req.bodyText !== undefined) {
    body = req.bodyText
  } else if (req.bodyBase64) {
    const bin = atob(req.bodyBase64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    body = bytes
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 20_000)
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body,
      signal: controller.signal
    })
    const contentType = res.headers.get('content-type') || ''
    if (req.responseType === 'base64') {
      const buf = new Uint8Array(await res.arrayBuffer())
      let bin = ''
      for (const b of buf) bin += String.fromCharCode(b)
      return { status: res.status, ok: res.ok, bodyBase64: btoa(bin), contentType }
    }
    return {
      status: res.status,
      ok: res.ok,
      text: await res.text(),
      contentType,
      etag: res.headers.get('etag') || undefined
    }
  } finally {
    clearTimeout(timer)
  }
}
