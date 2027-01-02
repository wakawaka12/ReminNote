import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSafeAttachmentFileName } from '../shared/sync'
import {
  CloudSyncEngine,
  type SyncHttpRequest,
  type SyncHttpResponse,
  type UnifiedSyncConfig,
  type UnifiedSyncResult
} from '../shared/syncEngine'
import type { ReminNoteDb } from './db'

export type CloudSyncResult = UnifiedSyncResult
export type CloudSyncConfig = UnifiedSyncConfig

export type CloudSyncOptions = {
  db: ReminNoteDb
  attachmentsDir: string
  fetchFn?: typeof globalThis.fetch
  timeoutMs?: number
}

/**
 * 桌面端云同步适配器（复用 src/shared/syncEngine.ts 统一状态机）。
 */
export class ReminNoteCloudSync {
  private readonly engine: CloudSyncEngine

  constructor(opts: CloudSyncOptions) {
    const fetchFn = opts.fetchFn ?? ((url, init) => globalThis.fetch(url, init))
    const timeoutMs = opts.timeoutMs ?? 20_000
    const { db, attachmentsDir } = opts

    this.engine = new CloudSyncEngine(
      {
        httpRequest: async (req: SyncHttpRequest): Promise<SyncHttpResponse> => {
          const body =
            req.bodyText !== undefined
              ? req.bodyText
              : req.bodyBytes !== undefined
                ? new Uint8Array(req.bodyBytes)
                : undefined
          const res = await fetchFn(req.url, {
            method: req.method,
            headers: req.headers,
            body,
            signal: AbortSignal.timeout(req.timeoutMs ?? timeoutMs)
          })
          const out: SyncHttpResponse = {
            ok: res.ok,
            status: res.status,
            etag: res.headers.get('etag'),
            contentType: res.headers.get('content-type') || ''
          }
          if (req.responseType === 'text') {
            out.text = await res.text()
          } else if (req.responseType === 'bytes') {
            out.bytes = new Uint8Array(await res.arrayBuffer())
          } else {
            void res.body?.cancel?.()
          }
          return out
        },
        getSettings: async () => db.getSettings(),
        setSetting: async (key, value, updatedAt) => {
          db.setSetting(key, value, updatedAt)
        },
        exportSyncBundleSince: async (sinceMs) => db.exportSyncBundleSince(sinceMs),
        applyRemoteSyncBundle: async (bundle, nowMs) => db.applyRemoteSyncBundle(bundle, nowMs),
        listLocalAttachments: async () => {
          const referenced = db
            .listAllReferencedAttachments()
            .filter((name) => isSafeAttachmentFileName(name) && existsSync(join(attachmentsDir, name)))
          if (referenced.length > 0) return referenced
          if (!existsSync(attachmentsDir)) return []
          return readdirSync(attachmentsDir).filter(isSafeAttachmentFileName)
        },
        readAttachment: async (fileName) => {
          if (!isSafeAttachmentFileName(fileName)) return null
          const fullPath = join(attachmentsDir, fileName)
          if (!existsSync(fullPath)) return null
          return new Uint8Array(readFileSync(fullPath))
        },
        writeAttachment: async (fileName, bytes) => {
          if (!isSafeAttachmentFileName(fileName)) return
          const fullPath = join(attachmentsDir, fileName)
          const tmp = `${fullPath}.tmp-${process.pid}-${Date.now()}`
          writeFileSync(tmp, Buffer.from(bytes))
          renameSync(tmp, fullPath)
        }
      },
      timeoutMs
    )
  }

  isSyncing(): boolean {
    return this.engine.isSyncing()
  }

  async syncNow(config: CloudSyncConfig): Promise<CloudSyncResult> {
    return this.engine.syncNow(config)
  }
}
