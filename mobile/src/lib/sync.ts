import {
  CloudSyncEngine,
  type SyncHttpRequest,
  type SyncHttpResponse,
  type UnifiedSyncConfig
} from '@shared/syncEngine'
import { isSafeAttachmentFileName } from '@shared/sync'
import {
  applyRemoteSyncBundle,
  exportSyncBundleSince,
  getAllSettingsMap,
  getAttachmentBlob,
  listStoredAttachmentNames,
  saveAttachmentBlob,
  setSetting
} from './db'
import { nativeHttpRequest } from './nativeBridge'

export type MobileSyncResult = {
  ok: boolean
  error: string | null
  changed: boolean
  serverTime: number | null
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunkSize = 8192
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(bin)
}

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export async function ensureMobileDeviceId(): Promise<string> {
  const settings = await getAllSettingsMap()
  if (settings['cloudSyncDeviceId']) return settings['cloudSyncDeviceId']
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(16).slice(2, 14)
  const id = `android-${rand}`
  await setSetting('cloudSyncDeviceId', id)
  return id
}

function resolveSyncMode(settings: Record<string, string>): 'webdav' | 'server' {
  if (settings['cloudSyncMode'] === 'server' || settings['cloudSyncMode'] === 'webdav') {
    return settings['cloudSyncMode']
  }
  if (settings['cloudSyncToken'] && !settings['cloudSyncWebdavUrl']) return 'server'
  return 'webdav'
}

const mobileSyncEngine = new CloudSyncEngine({
  httpRequest: async (req: SyncHttpRequest): Promise<SyncHttpResponse> => {
    const res = await nativeHttpRequest({
      url: req.url,
      method: req.method,
      headers: req.headers,
      bodyText: req.bodyText,
      bodyBase64: req.bodyBytes ? bytesToBase64(req.bodyBytes) : undefined,
      responseType: req.responseType === 'bytes' ? 'base64' : 'text',
      timeoutMs: req.timeoutMs ?? 20_000
    })
    return {
      ok: res.ok,
      status: res.status,
      etag: res.etag || null,
      contentType: res.contentType || '',
      text: res.text,
      bytes: res.bodyBase64 ? base64ToBytes(res.bodyBase64) : undefined
    }
  },
  getSettings: () => getAllSettingsMap(),
  setSetting: async (key, value, updatedAt) => {
    await setSetting(key, value, updatedAt)
  },
  exportSyncBundleSince: (sinceMs) => exportSyncBundleSince(sinceMs),
  applyRemoteSyncBundle: async (bundle) => {
    const applied = await applyRemoteSyncBundle(bundle)
    return {
      changedTasks: applied.changed,
      changedNotes: applied.changed,
      changedAnime: applied.changed,
      changedSettings: applied.changed,
      changedSettingKeys: [],
      referencedAttachments: applied.referencedAttachments
    }
  },
  listLocalAttachments: async () => {
    const names = await listStoredAttachmentNames()
    return names.filter(isSafeAttachmentFileName)
  },
  readAttachment: async (fileName) => {
    const blob = await getAttachmentBlob(fileName)
    if (!blob) return null
    return new Uint8Array(await blob.arrayBuffer())
  },
  writeAttachment: async (fileName, bytes, contentType) => {
    await saveAttachmentBlob(
      fileName,
      new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: contentType || 'image/jpeg'
      })
    )
  }
})

/**
 * 移动端云同步入口（复用 @shared/syncEngine 统一状态机）。
 */
export async function runMobileCloudSync(): Promise<MobileSyncResult> {
  const settings = await getAllSettingsMap()
  if (settings['cloudSyncEnabled'] !== '1') {
    return { ok: true, error: null, changed: false, serverTime: null }
  }
  const deviceId = await ensureMobileDeviceId()
  const config: UnifiedSyncConfig = {
    enabled: true,
    mode: resolveSyncMode(settings),
    serverUrl: settings['cloudSyncUrl'] || '',
    token: settings['cloudSyncToken'] || '',
    webdavUrl: settings['cloudSyncWebdavUrl'] || '',
    webdavUsername: settings['cloudSyncWebdavUsername'] || '',
    webdavPassword: settings['cloudSyncWebdavPassword'] || '',
    deviceId
  }
  const res = await mobileSyncEngine.syncNow(config)
  await setSetting('cloudSyncLastError', res.ok ? '' : res.error || '')
  return {
    ok: res.ok,
    error: res.error,
    changed: res.changedTasks || res.changedNotes || res.changedAnime || res.changedSettings,
    serverTime: res.serverTime
  }
}
