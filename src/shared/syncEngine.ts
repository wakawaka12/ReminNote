import type { CloudSyncMode } from './types'
import {
  MAX_SYNC_ATTACHMENT_BYTES,
  buildBasicAuthHeader,
  isSafeAttachmentFileName,
  isValidImageMagicBytes,
  mergeWebDavDocuments,
  normalizeSyncServerUrl,
  type SyncBundle,
  type SyncPushResponse,
  type WebDavSyncDocument
} from './sync'

export type SyncHttpRequest = {
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'MKCOL'
  headers?: Record<string, string>
  bodyText?: string
  bodyBytes?: Uint8Array
  responseType: 'text' | 'bytes' | 'none'
  timeoutMs?: number
}

export type SyncHttpResponse = {
  ok: boolean
  status: number
  etag: string | null
  contentType: string
  text?: string
  bytes?: Uint8Array
}

export type SyncApplyResult = {
  changedTasks: boolean
  changedNotes: boolean
  changedAnime: boolean
  changedSettings: boolean
  changedSettingKeys: string[]
  referencedAttachments: string[]
}

export type UnifiedSyncConfig = {
  enabled: boolean
  mode?: CloudSyncMode
  serverUrl: string
  token: string
  webdavUrl?: string
  webdavUsername?: string
  webdavPassword?: string
  deviceId: string
}

export type UnifiedSyncResult = {
  ok: boolean
  error: string | null
  changedTasks: boolean
  changedNotes: boolean
  changedAnime: boolean
  changedSettings: boolean
  changedSettingKeys: string[]
  serverTime: number | null
}

export interface SyncPlatformAdapter {
  httpRequest(req: SyncHttpRequest): Promise<SyncHttpResponse>
  getSettings(): Promise<Record<string, string>>
  setSetting(key: string, value: string, updatedAt: number): Promise<void>
  exportSyncBundleSince(sinceMs: number): Promise<SyncBundle>
  applyRemoteSyncBundle(bundle: SyncBundle, nowMs: number): Promise<SyncApplyResult>
  listLocalAttachments(): Promise<string[]>
  readAttachment(fileName: string): Promise<Uint8Array | null>
  writeAttachment(fileName: string, bytes: Uint8Array, contentType?: string): Promise<void>
  now?(): number
}

const MAX_WEBDAV_412_RETRIES = 2

/**
 * 跨端统一云同步状态机（Desktop 与 Mobile 共享）：
 * - 内置单飞互斥，避免并发重入
 * - 下载附件前强制校验体积与图片魔数
 * - WebDAV 模式先上传/校验并成功 PUT（含 ETag/If-Match 最多重试 2 次）后再提交本地状态
 * - Server 模式防范 NTP 时钟回拨漏推，并正确处理 remoteAttachments=[] 空数组场景
 */
export class CloudSyncEngine {
  private readonly adapter: SyncPlatformAdapter
  private readonly timeoutMs: number
  private inFlight: Promise<UnifiedSyncResult> | null = null

  constructor(adapter: SyncPlatformAdapter, timeoutMs = 20_000) {
    this.adapter = adapter
    this.timeoutMs = timeoutMs
  }

  isSyncing(): boolean {
    return this.inFlight !== null
  }

  async syncNow(config: UnifiedSyncConfig): Promise<UnifiedSyncResult> {
    if (this.inFlight) return this.inFlight
    const mode: CloudSyncMode = config.mode === 'server' ? 'server' : 'webdav'
    this.inFlight = (
      mode === 'webdav' ? this.doWebDavSync(config) : this.doServerSync(config)
    ).finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private now(): number {
    return this.adapter.now ? this.adapter.now() : Date.now()
  }

  private emptyResult(error: string | null = null, ok = false): UnifiedSyncResult {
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

  private isSafeDownloadedImage(bytes: Uint8Array | undefined): bytes is Uint8Array {
    return Boolean(
      bytes &&
        bytes.length > 0 &&
        bytes.length <= MAX_SYNC_ATTACHMENT_BYTES &&
        isValidImageMagicBytes(bytes)
    )
  }

  private async ensureWebDavDir(url: string, authHeader: string): Promise<void> {
    try {
      await this.adapter.httpRequest({
        url,
        method: 'MKCOL',
        headers: { Authorization: authHeader },
        responseType: 'none',
        timeoutMs: this.timeoutMs
      })
    } catch {
      // 部分 WebDAV 服务在目录已存在时会返非 2xx，后续 GET/PUT 会明确报错
    }
  }

  private parseWebDavJson(text: string | undefined): {
    doc: Partial<WebDavSyncDocument> | null
    error: string | null
  } {
    const trimmed = text?.trim() || ''
    if (!trimmed) return { doc: null, error: null }
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return { doc: null, error: 'WebDAV 返回非 JSON 数据（请检查地址或网络劫持）' }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { doc: null, error: 'WebDAV 同步文件格式无效' }
    }
    return { doc: parsed as Partial<WebDavSyncDocument>, error: null }
  }

  private async doWebDavSync(config: UnifiedSyncConfig): Promise<UnifiedSyncResult> {
    if (!config.enabled) return this.emptyResult(null, true)
    const baseUrl = normalizeSyncServerUrl(config.webdavUrl || '')
    const username = (config.webdavUsername || '').trim()
    const password = config.webdavPassword || ''
    if (!baseUrl) return this.emptyResult('WebDAV 地址无效')
    if (!username || !password) return this.emptyResult('请填写 WebDAV 账号和应用密码')

    const authHeader = buildBasicAuthHeader(username, password)
    const stateUrl = `${baseUrl}/sync-state.json`
    const attachmentsBaseUrl = `${baseUrl}/attachments`
    const nowMs = this.now()

    try {
      await this.ensureWebDavDir(`${baseUrl}/`, authHeader)
      await this.ensureWebDavDir(`${attachmentsBaseUrl}/`, authHeader)

      const getRes = await this.adapter.httpRequest({
        url: stateUrl,
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        responseType: 'text',
        timeoutMs: this.timeoutMs
      })

      let remoteDoc: Partial<WebDavSyncDocument> | null = null
      let remoteEtag: string | null = getRes.etag
      if (getRes.status === 401 || getRes.status === 403) {
        return this.emptyResult('WebDAV 鉴权失败，请检查账号或应用密码')
      }
      if (getRes.status === 200) {
        const parsed = this.parseWebDavJson(getRes.text)
        if (parsed.error) return this.emptyResult(parsed.error)
        remoteDoc = parsed.doc
      } else if (getRes.status !== 404) {
        return this.emptyResult(`WebDAV 读取失败 HTTP ${getRes.status}`)
      }

      const [localBundle, localAttachmentsRaw] = await Promise.all([
        this.adapter.exportSyncBundleSince(0),
        this.adapter.listLocalAttachments()
      ])
      const localAttachments = localAttachmentsRaw.filter(isSafeAttachmentFileName)

      const initialMerge = mergeWebDavDocuments(localBundle, localAttachments, remoteDoc, nowMs)
      let mergedDoc = initialMerge.mergedDoc
      const confirmedAttachments = new Set(mergedDoc.attachments)

      // 先上传远端缺失的本地附件
      for (const fileName of initialMerge.attachmentsToUpload) {
        if (!isSafeAttachmentFileName(fileName)) continue
        try {
          const bytes = await this.adapter.readAttachment(fileName)
          if (!bytes || bytes.length === 0) {
            confirmedAttachments.delete(fileName)
            continue
          }
          const putImg = await this.adapter.httpRequest({
            url: `${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`,
            method: 'PUT',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/octet-stream'
            },
            bodyBytes: bytes,
            responseType: 'none',
            timeoutMs: this.timeoutMs
          })
          if (putImg.ok) confirmedAttachments.add(fileName)
          else confirmedAttachments.delete(fileName)
        } catch {
          confirmedAttachments.delete(fileName)
        }
      }

      mergedDoc.attachments = Array.from(confirmedAttachments).sort()

      const putWithEtag = async (
        doc: WebDavSyncDocument,
        etag: string | null
      ): Promise<SyncHttpResponse> => {
        const headers: Record<string, string> = {
          Authorization: authHeader,
          'Content-Type': 'application/json; charset=utf-8'
        }
        if (etag) headers['If-Match'] = etag
        return this.adapter.httpRequest({
          url: stateUrl,
          method: 'PUT',
          headers,
          bodyText: JSON.stringify(doc),
          responseType: 'none',
          timeoutMs: this.timeoutMs
        })
      }

      // PUT 成功后再提交本地数据库，避免写入失败时产生半状态
      let putRes = await putWithEtag(mergedDoc, remoteEtag)
      let retries = 0
      while (putRes.status === 412 && retries < MAX_WEBDAV_412_RETRIES) {
        retries += 1
        const retryGet = await this.adapter.httpRequest({
          url: stateUrl,
          method: 'GET',
          headers: { Authorization: authHeader, Accept: 'application/json' },
          responseType: 'text',
          timeoutMs: this.timeoutMs
        })
        if (retryGet.status !== 200) {
          return this.emptyResult(`WebDAV 并发冲突重拉失败 HTTP ${retryGet.status}`)
        }
        const parsedRetry = this.parseWebDavJson(retryGet.text)
        if (parsedRetry.error) return this.emptyResult(parsedRetry.error)
        const remerged = mergeWebDavDocuments(
          localBundle,
          Array.from(confirmedAttachments),
          parsedRetry.doc,
          nowMs
        )
        mergedDoc = remerged.mergedDoc
        const unionAttachments = new Set([
          ...remerged.mergedDoc.attachments,
          ...confirmedAttachments
        ])
        mergedDoc.attachments = Array.from(unionAttachments).sort()
        remoteEtag = retryGet.etag
        putRes = await putWithEtag(mergedDoc, remoteEtag)
      }

      if (!putRes.ok) {
        if (putRes.status === 401 || putRes.status === 403) {
          return this.emptyResult('WebDAV 写入被拒绝，请检查权限或应用密码')
        }
        return this.emptyResult(`WebDAV 写入失败 HTTP ${putRes.status}`)
      }

      const applied = await this.adapter.applyRemoteSyncBundle(mergedDoc.bundle, nowMs)

      // 拉取本地缺失的远端附件（魔数 + 大小严格校验）
      const localSet = new Set(localAttachments)
      const remoteAttachmentList = new Set([
        ...initialMerge.attachmentsToDownload,
        ...mergedDoc.attachments.filter((n) => !localSet.has(n))
      ])
      for (const fileName of remoteAttachmentList) {
        if (!isSafeAttachmentFileName(fileName) || localSet.has(fileName)) continue
        try {
          const imgRes = await this.adapter.httpRequest({
            url: `${attachmentsBaseUrl}/${encodeURIComponent(fileName)}`,
            method: 'GET',
            headers: { Authorization: authHeader },
            responseType: 'bytes',
            timeoutMs: this.timeoutMs
          })
          if (imgRes.ok && this.isSafeDownloadedImage(imgRes.bytes)) {
            await this.adapter.writeAttachment(fileName, imgRes.bytes, imgRes.contentType)
            localSet.add(fileName)
          }
        } catch {
          // 下次同步自动补拉
        }
      }

      await this.adapter.setSetting('cloudSyncLastPushAt', String(nowMs), nowMs)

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
      const rawMsg = err instanceof Error ? err.message : ''
      const msg =
        err instanceof Error && err.name === 'TimeoutError'
          ? 'WebDAV 连接超时'
          : /CLEARTEXT communication/i.test(rawMsg)
            ? '安卓端不支持 IP 明文 HTTP，请改用 HTTPS 或 .local 域名'
            : rawMsg || 'WebDAV 网络异常'
      return this.emptyResult(msg)
    }
  }

  private async doServerSync(config: UnifiedSyncConfig): Promise<UnifiedSyncResult> {
    if (!config.enabled) return this.emptyResult(null, true)
    const baseUrl = normalizeSyncServerUrl(config.serverUrl)
    const token = config.token.trim()
    if (!baseUrl) return this.emptyResult('云同步服务器地址无效')
    if (token.length < 16) return this.emptyResult('云同步 Token 缺失或过短')

    const settings = await this.adapter.getSettings()
    const prevCursor = Math.max(0, Number(settings['cloudSyncCursor'] || 0) || 0)
    const prevPushAt = Math.max(0, Number(settings['cloudSyncLastPushAt'] || 0) || 0)
    const pushStartedAt = this.now()
    // 防范 NTP 时钟向后回拨超 60s 导致漏推：仅在 prevPushAt <= pushStartedAt 时使用增量起点
    const sinceMs =
      prevPushAt > 0 && prevPushAt <= pushStartedAt ? Math.max(0, prevPushAt - 60_000) : 0

    const [localBundle, localAttachmentsRaw] = await Promise.all([
      this.adapter.exportSyncBundleSince(sinceMs),
      this.adapter.listLocalAttachments()
    ])
    const referencedLocal = localAttachmentsRaw.filter(isSafeAttachmentFileName)

    try {
      const res = await this.adapter.httpRequest({
        url: `${baseUrl}/api/sync`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        bodyText: JSON.stringify({
          deviceId: config.deviceId,
          cursor: prevCursor,
          changes: localBundle,
          attachmentsPresent: referencedLocal
        }),
        responseType: 'text',
        timeoutMs: this.timeoutMs
      })
      if (!res.ok) {
        const snippet = res.text ? `: ${res.text.slice(0, 80)}` : ''
        return this.emptyResult(
          res.status === 401
            ? '云同步鉴权失败（Token 不匹配）'
            : `云同步请求失败 HTTP ${res.status}${snippet}`
        )
      }

      let data: SyncPushResponse
      try {
        data = JSON.parse(res.text || '{}') as SyncPushResponse
      } catch {
        return this.emptyResult('云同步服务端返回非 JSON 数据')
      }

      const applied = await this.adapter.applyRemoteSyncBundle(
        data.changes,
        data.serverTime || this.now()
      )

      for (const fileName of data.missingAttachments ?? []) {
        if (!isSafeAttachmentFileName(fileName)) continue
        try {
          const bytes = await this.adapter.readAttachment(fileName)
          if (!bytes || bytes.length === 0) continue
          await this.adapter.httpRequest({
            url: `${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`,
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream'
            },
            bodyBytes: bytes,
            responseType: 'none',
            timeoutMs: this.timeoutMs
          })
        } catch {
          // 单个附件失败下次重试
        }
      }

      const localSet = new Set(referencedLocal)
      const hasRemoteList = Array.isArray(data.remoteAttachments)
      const remoteSet = new Set(hasRemoteList ? data.remoteAttachments : [])
      for (const fileName of applied.referencedAttachments) {
        if (!isSafeAttachmentFileName(fileName) || localSet.has(fileName)) continue
        if (hasRemoteList && !remoteSet.has(fileName)) continue
        try {
          const imgRes = await this.adapter.httpRequest({
            url: `${baseUrl}/api/attachments/${encodeURIComponent(fileName)}`,
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            responseType: 'bytes',
            timeoutMs: this.timeoutMs
          })
          if (imgRes.ok && this.isSafeDownloadedImage(imgRes.bytes)) {
            await this.adapter.writeAttachment(fileName, imgRes.bytes, imgRes.contentType)
            localSet.add(fileName)
          }
        } catch {
          // 下次重试
        }
      }

      await this.adapter.setSetting(
        'cloudSyncCursor',
        String(Math.max(prevCursor, Number(data.cursor || 0))),
        pushStartedAt
      )
      await this.adapter.setSetting('cloudSyncLastPushAt', String(pushStartedAt), pushStartedAt)

      return {
        ok: true,
        error: null,
        changedTasks: applied.changedTasks,
        changedNotes: applied.changedNotes,
        changedAnime: applied.changedAnime,
        changedSettings: applied.changedSettings,
        changedSettingKeys: applied.changedSettingKeys,
        serverTime: data.serverTime || this.now()
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : ''
      const msg =
        err instanceof Error && err.name === 'TimeoutError'
          ? '云同步连接超时'
          : /CLEARTEXT communication/i.test(rawMsg)
            ? '安卓端不支持 IP 明文 HTTP，请改用 HTTPS 或 .local 域名'
            : rawMsg || '云同步网络异常'
      return this.emptyResult(msg)
    }
  }
}
