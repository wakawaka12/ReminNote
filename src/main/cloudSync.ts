import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildBasicAuthHeader,
  isSafeAttachmentFileName,
  mergeWebDavDocuments,
  normalizeSyncServerUrl,
  type SyncPushResponse,
  type WebDavSyncDocument
} from '../shared/sync'
import type { CloudSyncMode } from '../shared/types'
import type { ReminNoteDb } from './db'

export type CloudSyncResult = {
  ok: boolean
  error: string | null
  changedTasks: boolean
  changedNotes: boolean
  changedAnime: boolean
  changedSettings: boolean
  changedSettingKeys: string[]
  serverTime: number | null
}

export type CloudSyncConfig = {
  enabled: boolean
  mode?: CloudSyncMode
  serverUrl: string
  token: string
  webdavUrl?: string
  webdavUsername?: string
  webdavPassword?: string
  deviceId: string
}

export type CloudSyncOptions = {
  db: ReminNoteDb
  attachmentsDir: string
  fetchFn?: typeof globalThis.fetch
  timeoutMs?: number
}

/**
 * 桌面端云同步客户端（支持 WebDAV 免服务器 与 自建 sync-server 双模式）：
 * - 单飞互斥，避免并发重入
 * - 自建服务端走 server_seq 增量游标；WebDAV 走 sync-state.json 快照 LWW + 墓碑合并
 * - 附件双向按需上传/下载（原子写入，防损坏）
 */
export class ReminNoteCloudSync {
  private readonly db: ReminNoteDb
  private readonly attachmentsDir: string
  private readonly fetchFn: typeof globalThis.fetch
  private readonly timeoutMs: number
  private inFlight: Promise<CloudSyncResult> | null = null

  constructor(opts: CloudSyncOptions) {
    this.db = opts.db
    this.attachmentsDir = opts.attachmentsDir
    this.fetchFn = opts.fetchFn ?? ((url, init) => globalThis.fetch(url, init))
    this.timeoutMs = opts.timeoutMs ?? 20_000
  }

  isSyncing(): boolean {
    return this.inFlight !== null
  }

  async syncNow(config: CloudSyncConfig): Promise<CloudSyncResult> {
    if (this.inFlight) {
      return this.inFlight
    }
    const mode: CloudSyncMode = config.mode === 'server' ? 'server' : 'webdav'
    this.inFlight = (mode === 'webdav' ? this.doWebDavSync(config) : this.doServerSync(config)).finally(
      () => {
        this.inFlight = null
      }
    )
    return this.inFlight
  }

  private emptyResult(error: string | null = null, ok = false): CloudSyncResult {
    return {
      ok,
      error,
      changedTasks: false,
      changedNotes: false,
      changedAnime: false,
      changedSettings: false,
      changedSettingKeys: [],
      serverTime: null
    }
  }

  private async ensureWebDavDir(url: string, authHeader: string): Promise<void> {
    try {
      const res = await this.fetchFn(url, {
        method: 'MKCOL',
        headers: { Authorization: authHeader },
        signal: AbortSignal.timeout(this.timeoutMs)
      })
      void res.body?.cancel?.()
    } catch {
      // 部分 WebDAV 服务（如已存在目录返回异常状态）会在后续 GET/PUT 明确报错
    }
  }

  private async doWebDavSync(config: CloudSyncConfig): Promise<CloudSyncResult> {
    if (!config.enabled) return this.emptyResult(null, true)
    const baseUrl = normalizeSyncServerUrl(config.webdavUrl || '')
    const username = (config.webdavUsername || '').trim()
    const password = config.webdavPassword || ''
    if (!baseUrl) return this.emptyResult('WebDAV 地址无效')
    if (!username || !password) return this.emptyResult('请填写 WebDAV 账号和应用密码')

    const authHeader = buildBasicAuthHeader(username, password)
    const stateUrl = `${baseUrl}/sync-state.json`
    const attachmentsBaseUrl = `${baseUrl}/attachments`
    const nowMs = Date.now()

    try {
      await this.ensureWebDavDir(`${baseUrl}/`, authHeader)
      await this.ensureWebDavDir(`${attachmentsBaseUrl}/`, authHeader)

      const getRes = await this.fetchFn(stateUrl, {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(this.timeoutMs)
      })

      let remoteDoc: Partial<WebDavSyncDocument> | null = null
      let remoteEtag: string | null = getRes.headers.get('etag')
      if (getRes.status === 401 || getRes.status === 403) {
        return this.emptyResult('WebDAV 鉴权失败，请检查账号或应用密码')
      }
      if (getRes.status === 200) {
        const text = await getRes.text()
        if (text.trim()) {
          try {
            remoteDoc = JSON.parse(text) as Partial<WebDavSyncDocument>
          } catch {
            return this.emptyResult('WebDAV 返回非 JSON 数据（请检查地址或网络劫持）')
          }
          if (!remoteDoc || typeof remoteDoc !== 'object' || Array.isArray(remoteDoc)) {
            return this.emptyResult('WebDAV 同步文件格式无效')
          }
        }
      } else if (getRes.status !== 404) {
        return this.emptyResult(`WebDAV 读取失败 HTTP ${getRes.status}`)
      }

      const localBundle = this.db.exportSyncBundleSince(0)
      const localAttachments = this.db
        .listAllReferencedAttachments()
        .filter((name) => isSafeAttachmentFileName(name) && existsSync(join(this.attachmentsDir, name)))

      const { mergedDoc, attachmentsToUpload, attachmentsToDownload } = mergeWebDavDocuments(
        localBundle,
        localAttachments,
        remoteDoc,
        nowMs
      )

      const applied = this.db.applyRemoteSyncBundle(mergedDoc.bundle, nowMs)

      // 上传远端缺失的本地附件
      const confirmedAttachments = new Set(mergedDoc.attachments)
      for (const fileName of attachmentsToUpload) {
        if (!isSafeAttachmentFileName(fileName)) continue
        const fullPath = join(this.attachmentsDir, fileName)
        if (!existsSync(fullPath)) continue
        try {
          const buf = readFileSync(fullPath)
          const putImg = await this.fetchFn(`${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`, {
            method: 'PUT',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/octet-stream'
            },
            body: new Uint8Array(buf),
            signal: AbortSignal.timeout(this.timeoutMs)
          })
          if (putImg.ok) confirmedAttachments.add(fileName)
          else confirmedAttachments.delete(fileName)
        } catch {
          confirmedAttachments.delete(fileName)
        }
      }

      // 下载本地缺失的远端附件
      for (const fileName of attachmentsToDownload) {
        if (!isSafeAttachmentFileName(fileName)) continue
        const fullPath = join(this.attachmentsDir, fileName)
        if (existsSync(fullPath)) continue
        try {
          const imgRes = await this.fetchFn(`${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`, {
            method: 'GET',
            headers: { Authorization: authHeader },
            signal: AbortSignal.timeout(this.timeoutMs)
          })
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer())
            if (buf.length > 0) {
              const tmp = `${fullPath}.tmp-${process.pid}-${Date.now()}`
              writeFileSync(tmp, buf)
              renameSync(tmp, fullPath)
            }
          }
        } catch {
          // 下次同步自动补拉
        }
      }

      mergedDoc.attachments = Array.from(confirmedAttachments).sort()

      const putHeaders: Record<string, string> = {
        Authorization: authHeader,
        'Content-Type': 'application/json; charset=utf-8'
      }
      if (remoteEtag) putHeaders['If-Match'] = remoteEtag

      let putRes = await this.fetchFn(stateUrl, {
        method: 'PUT',
        headers: putHeaders,
        body: JSON.stringify(mergedDoc),
        signal: AbortSignal.timeout(this.timeoutMs)
      })

      // 412 并发冲突：重拉远端并重新合并后重试一次，防止静默覆盖
      if (putRes.status === 412) {
        const retryGet = await this.fetchFn(stateUrl, {
          method: 'GET',
          headers: { Authorization: authHeader, Accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs)
        })
        if (retryGet.status === 200) {
          const retryText = await retryGet.text()
          if (retryText.trim()) {
            const latestRemote = JSON.parse(retryText) as Partial<WebDavSyncDocument>
            const remerged = mergeWebDavDocuments(
              this.db.exportSyncBundleSince(0),
              Array.from(confirmedAttachments),
              latestRemote,
              nowMs
            )
            this.db.applyRemoteSyncBundle(remerged.mergedDoc.bundle, nowMs)
            remerged.mergedDoc.attachments = Array.from(confirmedAttachments).sort()
            const retryHeaders: Record<string, string> = {
              Authorization: authHeader,
              'Content-Type': 'application/json; charset=utf-8'
            }
            const nextEtag = retryGet.headers.get('etag')
            if (nextEtag) retryHeaders['If-Match'] = nextEtag
            putRes = await this.fetchFn(stateUrl, {
              method: 'PUT',
              headers: retryHeaders,
              body: JSON.stringify(remerged.mergedDoc),
              signal: AbortSignal.timeout(this.timeoutMs)
            })
          }
        }
      }
      if (!putRes.ok) {
        if (putRes.status === 401 || putRes.status === 403) {
          return this.emptyResult('WebDAV 写入被拒绝，请检查权限或应用密码')
        }
        return this.emptyResult(`WebDAV 写入失败 HTTP ${putRes.status}`)
      }

      this.db.setSetting('cloudSyncLastPushAt', String(nowMs), nowMs)

      return {
        ok: true,
        error: null,
        changedTasks: applied.changedTasks,
        changedNotes: applied.changedNotes,
        changedAnime: applied.changedAnime,
        changedSettings: applied.changedSettings,
        changedSettingKeys: applied.changedSettingKeys,
        serverTime: nowMs
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'TimeoutError'
            ? 'WebDAV 连接超时'
            : err.message
          : 'WebDAV 网络异常'
      return this.emptyResult(msg)
    }
  }

  private async doServerSync(config: CloudSyncConfig): Promise<CloudSyncResult> {
    if (!config.enabled) return this.emptyResult(null, true)
    const baseUrl = normalizeSyncServerUrl(config.serverUrl)
    const token = config.token.trim()
    if (!baseUrl) return this.emptyResult('云同步服务器地址无效')
    if (token.length < 16) return this.emptyResult('云同步 Token 缺失或过短')

    const settings = this.db.getSettings()
    const prevCursor = Math.max(0, Number(settings['cloudSyncCursor'] || 0) || 0)
    const prevPushAt = Math.max(0, Number(settings['cloudSyncLastPushAt'] || 0) || 0)
    const sinceMs = prevPushAt > 0 ? Math.max(0, prevPushAt - 60_000) : 0
    const pushStartedAt = Date.now()

    const localBundle = this.db.exportSyncBundleSince(sinceMs)
    const referencedLocal = this.db
      .listAllReferencedAttachments()
      .filter((name) => isSafeAttachmentFileName(name) && existsSync(join(this.attachmentsDir, name)))

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }

    try {
      const res = await this.fetchFn(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          deviceId: config.deviceId,
          cursor: prevCursor,
          changes: localBundle,
          attachmentsPresent: referencedLocal
        }),
        signal: AbortSignal.timeout(this.timeoutMs)
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        return this.emptyResult(
          res.status === 401
            ? '云同步鉴权失败（Token 不匹配）'
            : `云同步请求失败 HTTP ${res.status}${text ? `: ${text.slice(0, 80)}` : ''}`
        )
      }

      const data = (await res.json()) as SyncPushResponse
      const applied = this.db.applyRemoteSyncBundle(data.changes, data.serverTime || Date.now())

      for (const fileName of data.missingAttachments ?? []) {
        if (!isSafeAttachmentFileName(fileName)) continue
        const fullPath = join(this.attachmentsDir, fileName)
        if (!existsSync(fullPath)) continue
        try {
          const buf = readFileSync(fullPath)
          await this.fetchFn(`${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream'
            },
            body: new Uint8Array(buf),
            signal: AbortSignal.timeout(this.timeoutMs)
          })
        } catch {
          // 单个附件失败下次重试
        }
      }

      const remoteSet = new Set(data.remoteAttachments ?? [])
      for (const fileName of applied.referencedAttachments) {
        if (!isSafeAttachmentFileName(fileName)) continue
        const fullPath = join(this.attachmentsDir, fileName)
        if (existsSync(fullPath)) continue
        if (remoteSet.size > 0 && !remoteSet.has(fileName)) continue
        try {
          const imgRes = await this.fetchFn(
            `${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`,
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(this.timeoutMs)
            }
          )
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer())
            if (buf.length > 0) {
              const tmp = `${fullPath}.tmp-${process.pid}-${Date.now()}`
              writeFileSync(tmp, buf)
              renameSync(tmp, fullPath)
            }
          }
        } catch {
          // 下次重试
        }
      }

      this.db.setSetting(
        'cloudSyncCursor',
        String(Math.max(prevCursor, Number(data.cursor || 0))),
        pushStartedAt
      )
      this.db.setSetting('cloudSyncLastPushAt', String(pushStartedAt), pushStartedAt)

      return {
        ok: true,
        error: null,
        changedTasks: applied.changedTasks,
        changedNotes: applied.changedNotes,
        changedAnime: applied.changedAnime,
        changedSettings: applied.changedSettings,
        changedSettingKeys: applied.changedSettingKeys,
        serverTime: data.serverTime || Date.now()
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'TimeoutError'
            ? '云同步连接超时'
            : err.message
          : '云同步网络异常'
      return this.emptyResult(msg)
    }
  }
}
