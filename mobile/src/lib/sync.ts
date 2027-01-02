import {
  buildBasicAuthHeader,
  isSafeAttachmentFileName,
  mergeWebDavDocuments,
  normalizeSyncServerUrl,
  type SyncPushResponse,
  type WebDavSyncDocument
} from '@shared/sync'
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

let syncInFlight: Promise<MobileSyncResult> | null = null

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

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  const chunkSize = 8192
  for (let i = 0; i < buf.length; i += chunkSize) {
    bin += String.fromCharCode(...buf.subarray(i, i + chunkSize))
  }
  return btoa(bin)
}

function base64ToBlob(base64: string, mime = 'application/octet-stream'): Blob {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export function runMobileCloudSync(): Promise<MobileSyncResult> {
  if (syncInFlight) return syncInFlight
  syncInFlight = doMobileSync().finally(() => {
    syncInFlight = null
  })
  return syncInFlight
}

async function doMobileSync(): Promise<MobileSyncResult> {
  const settings = await getAllSettingsMap()
  if (settings['cloudSyncEnabled'] !== '1') {
    return { ok: true, error: null, changed: false, serverTime: null }
  }
  const mode = resolveSyncMode(settings)
  return mode === 'webdav' ? doWebDavSync(settings) : doServerSync(settings)
}

async function doWebDavSync(settings: Record<string, string>): Promise<MobileSyncResult> {
  const baseUrl = normalizeSyncServerUrl(settings['cloudSyncWebdavUrl'] || '')
  const username = (settings['cloudSyncWebdavUsername'] || '').trim()
  const password = settings['cloudSyncWebdavPassword'] || ''
  if (!baseUrl) return { ok: false, error: 'WebDAV 地址无效', changed: false, serverTime: null }
  if (!username || !password) {
    return { ok: false, error: '请填写 WebDAV 账号与应用密码', changed: false, serverTime: null }
  }

  const authHeader = buildBasicAuthHeader(username, password)
  const stateUrl = `${baseUrl}/sync-state.json`
  const attachmentsBaseUrl = `${baseUrl}/attachments`
  const nowMs = Date.now()

  try {
    await nativeHttpRequest({
      url: `${baseUrl}/`,
      method: 'MKCOL',
      headers: { Authorization: authHeader }
    }).catch(() => undefined)
    await nativeHttpRequest({
      url: `${attachmentsBaseUrl}/`,
      method: 'MKCOL',
      headers: { Authorization: authHeader }
    }).catch(() => undefined)

    const getRes = await nativeHttpRequest({
      url: stateUrl,
      method: 'GET',
      headers: { Authorization: authHeader, Accept: 'application/json' },
      responseType: 'text'
    })

    let remoteDoc: Partial<WebDavSyncDocument> | null = null
    let remoteEtag: string | null = getRes.etag || null
    if (getRes.status === 401 || getRes.status === 403) {
      return { ok: false, error: 'WebDAV 鉴权失败，请检查账号或应用密码', changed: false, serverTime: null }
    }
    if (getRes.status === 200 && getRes.text?.trim()) {
      try {
        remoteDoc = JSON.parse(getRes.text) as Partial<WebDavSyncDocument>
      } catch {
        return { ok: false, error: 'WebDAV 返回非 JSON 数据', changed: false, serverTime: null }
      }
      if (!remoteDoc || typeof remoteDoc !== 'object' || Array.isArray(remoteDoc)) {
        return { ok: false, error: 'WebDAV 同步文件格式无效', changed: false, serverTime: null }
      }
    } else if (getRes.status !== 404 && !getRes.ok) {
      return { ok: false, error: `WebDAV 读取失败 HTTP ${getRes.status}`, changed: false, serverTime: null }
    }

    const [localBundle, storedAttachments] = await Promise.all([
      exportSyncBundleSince(0),
      listStoredAttachmentNames()
    ])
    const { mergedDoc, attachmentsToUpload, attachmentsToDownload } = mergeWebDavDocuments(
      localBundle,
      storedAttachments,
      remoteDoc,
      nowMs
    )
    const applied = await applyRemoteSyncBundle(mergedDoc.bundle)

    const confirmed = new Set(mergedDoc.attachments)
    for (const fileName of attachmentsToUpload) {
      if (!isSafeAttachmentFileName(fileName)) continue
      const blob = await getAttachmentBlob(fileName)
      if (!blob) continue
      try {
        const b64 = await blobToBase64(blob)
        const upRes = await nativeHttpRequest({
          url: `${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`,
          method: 'PUT',
          headers: {
            Authorization: authHeader,
            'Content-Type': blob.type || 'application/octet-stream'
          },
          bodyBase64: b64
        })
        if (upRes.ok) confirmed.add(fileName)
        else confirmed.delete(fileName)
      } catch {
        confirmed.delete(fileName)
      }
    }

    for (const fileName of attachmentsToDownload) {
      if (!isSafeAttachmentFileName(fileName)) continue
      try {
        const downRes = await nativeHttpRequest({
          url: `${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`,
          method: 'GET',
          headers: { Authorization: authHeader },
          responseType: 'base64'
        })
        if (downRes.ok && downRes.bodyBase64) {
          await saveAttachmentBlob(
            fileName,
            base64ToBlob(downRes.bodyBase64, downRes.contentType || 'image/jpeg')
          )
        }
      } catch {
        // 下次重试
      }
    }

    mergedDoc.attachments = Array.from(confirmed).sort()
    const putHeaders: Record<string, string> = {
      Authorization: authHeader,
      'Content-Type': 'application/json; charset=utf-8'
    }
    if (remoteEtag) putHeaders['If-Match'] = remoteEtag

    let putRes = await nativeHttpRequest({
      url: stateUrl,
      method: 'PUT',
      headers: putHeaders,
      bodyText: JSON.stringify(mergedDoc)
    })

    if (putRes.status === 412) {
      const retryGet = await nativeHttpRequest({
        url: stateUrl,
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        responseType: 'text'
      })
      if (retryGet.status === 200 && retryGet.text?.trim()) {
        const latestRemote = JSON.parse(retryGet.text) as Partial<WebDavSyncDocument>
        const remerged = mergeWebDavDocuments(
          await exportSyncBundleSince(0),
          Array.from(confirmed),
          latestRemote,
          nowMs
        )
        await applyRemoteSyncBundle(remerged.mergedDoc.bundle)
        remerged.mergedDoc.attachments = Array.from(confirmed).sort()
        const retryHeaders: Record<string, string> = {
          Authorization: authHeader,
          'Content-Type': 'application/json; charset=utf-8'
        }
        if (retryGet.etag) retryHeaders['If-Match'] = retryGet.etag
        putRes = await nativeHttpRequest({
          url: stateUrl,
          method: 'PUT',
          headers: retryHeaders,
          bodyText: JSON.stringify(remerged.mergedDoc)
        })
      }
    }
    if (!putRes.ok) {
      return {
        ok: false,
        error: putRes.status === 401 || putRes.status === 403
          ? 'WebDAV 写入被拒绝'
          : `WebDAV 写入失败 HTTP ${putRes.status}`,
        changed: applied.changed,
        serverTime: null
      }
    }

    await setSetting('cloudSyncLastPushAt', String(nowMs), nowMs)
    await setSetting('cloudSyncLastError', '', nowMs)
    return { ok: true, error: null, changed: applied.changed, serverTime: nowMs }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'WebDAV 网络异常，已离线保存'
    await setSetting('cloudSyncLastError', msg)
    return { ok: false, error: msg, changed: false, serverTime: null }
  }
}

async function doServerSync(settings: Record<string, string>): Promise<MobileSyncResult> {
  const baseUrl = normalizeSyncServerUrl(settings['cloudSyncUrl'] || '')
  const token = (settings['cloudSyncToken'] || '').trim()
  if (!baseUrl) return { ok: false, error: '同步地址无效', changed: false, serverTime: null }
  if (token.length < 16) {
    return { ok: false, error: '请先填写或粘贴配对码', changed: false, serverTime: null }
  }

  const deviceId = await ensureMobileDeviceId()
  const prevCursor = Math.max(0, Number(settings['cloudSyncCursor'] || 0) || 0)
  const prevPushAt = Math.max(0, Number(settings['cloudSyncLastPushAt'] || 0) || 0)
  const sinceMs = prevPushAt > 0 ? Math.max(0, prevPushAt - 60_000) : 0
  const pushStartedAt = Date.now()

  const [localBundle, storedAttachments] = await Promise.all([
    exportSyncBundleSince(sinceMs),
    listStoredAttachmentNames()
  ])
  const attachmentsPresent = storedAttachments.filter(isSafeAttachmentFileName)

  try {
    const res = await nativeHttpRequest({
      url: `${baseUrl}/api/sync`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      bodyText: JSON.stringify({
        deviceId,
        cursor: prevCursor,
        changes: localBundle,
        attachmentsPresent
      }),
      responseType: 'text'
    })

    if (!res.ok) {
      return {
        ok: false,
        error: res.status === 401 ? 'Token 鉴权失败' : `同步失败 HTTP ${res.status}`,
        changed: false,
        serverTime: null
      }
    }

    const data = JSON.parse(res.text || '{}') as SyncPushResponse
    const applied = await applyRemoteSyncBundle(data.changes)

    for (const fileName of data.missingAttachments ?? []) {
      if (!isSafeAttachmentFileName(fileName)) continue
      const blob = await getAttachmentBlob(fileName)
      if (!blob) continue
      try {
        await nativeHttpRequest({
          url: `${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`,
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': blob.type || 'application/octet-stream'
          },
          bodyBase64: await blobToBase64(blob)
        })
      } catch {
        // 下次同步重试
      }
    }

    const localSet = new Set(storedAttachments)
    const remoteSet = new Set(data.remoteAttachments ?? [])
    for (const fileName of applied.referencedAttachments) {
      if (!isSafeAttachmentFileName(fileName) || localSet.has(fileName)) continue
      if (remoteSet.size > 0 && !remoteSet.has(fileName)) continue
      try {
        const downRes = await nativeHttpRequest({
          url: `${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`,
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          responseType: 'base64'
        })
        if (downRes.ok && downRes.bodyBase64) {
          await saveAttachmentBlob(
            fileName,
            base64ToBlob(downRes.bodyBase64, downRes.contentType || 'image/jpeg')
          )
        }
      } catch {
        // 下次同步重试
      }
    }

    const nextCursor = Math.max(prevCursor, Number(data.cursor || 0))
    await setSetting('cloudSyncCursor', String(nextCursor), pushStartedAt)
    await setSetting('cloudSyncLastPushAt', String(pushStartedAt), pushStartedAt)
    await setSetting('cloudSyncLastError', '', pushStartedAt)

    return {
      ok: true,
      error: null,
      changed: applied.changed,
      serverTime: data.serverTime || Date.now()
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络异常，已离线保存'
    await setSetting('cloudSyncLastError', msg)
    return { ok: false, error: msg, changed: false, serverTime: null }
  }
}
