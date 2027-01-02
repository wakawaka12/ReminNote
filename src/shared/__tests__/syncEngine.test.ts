import { describe, expect, it, vi } from 'vitest'
import { createEmptySyncBundle, type SyncBundle } from '../sync'
import { CloudSyncEngine, type SyncHttpRequest, type SyncHttpResponse, type SyncPlatformAdapter } from '../syncEngine'

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

function makeAdapter(
  httpHandler: (req: SyncHttpRequest) => Promise<SyncHttpResponse>,
  overrides: Partial<SyncPlatformAdapter> = {}
): {
  adapter: SyncPlatformAdapter
  settings: Map<string, string>
  appliedBundles: SyncBundle[]
  writtenFiles: Map<string, Uint8Array>
} {
  const settings = new Map<string, string>()
  const appliedBundles: SyncBundle[] = []
  const writtenFiles = new Map<string, Uint8Array>()

  const adapter: SyncPlatformAdapter = {
    httpRequest: httpHandler,
    getSettings: async () => Object.fromEntries(settings.entries()),
    setSetting: async (k, v) => {
      settings.set(k, v)
    },
    exportSyncBundleSince: async () => createEmptySyncBundle(),
    applyRemoteSyncBundle: async (bundle) => {
      appliedBundles.push(bundle)
      return {
        changedTasks: bundle.tasks.length > 0,
        changedNotes: bundle.notes.length > 0,
        changedAnime: bundle.anime.length > 0,
        changedSettings: bundle.settings.length > 0,
        changedSettingKeys: [],
        referencedAttachments: bundle.tasks.flatMap((t) => (t.imagePath ? [t.imagePath] : []))
      }
    },
    listLocalAttachments: async () => Array.from(writtenFiles.keys()),
    readAttachment: async (name) => writtenFiles.get(name) ?? null,
    writeAttachment: async (name, bytes) => {
      writtenFiles.set(name, bytes)
    },
    now: () => 1700000000000,
    ...overrides
  }
  return { adapter, settings, appliedBundles, writtenFiles }
}

describe('CloudSyncEngine', () => {
  it('WebDAV PUT 失败时不提前提交本地 applyRemoteSyncBundle', async () => {
    const { adapter, appliedBundles } = makeAdapter(async (req) => {
      if (req.method === 'MKCOL') return { ok: true, status: 201, etag: null, contentType: '' }
      if (req.method === 'GET') {
        return {
          ok: true,
          status: 200,
          etag: '"v1"',
          contentType: 'application/json',
          text: JSON.stringify({
            version: 1,
            updatedAt: 1000,
            bundle: {
              ...createEmptySyncBundle(),
              notes: [
                {
                  id: 'n1',
                  content: '远端闪念',
                  url: null,
                  imagePath: null,
                  status: 'active',
                  archivedMdPath: null,
                  promotedTaskId: null,
                  createdAt: 1000,
                  updatedAt: 1000
                }
              ]
            },
            attachments: []
          })
        }
      }
      return { ok: false, status: 500, etag: null, contentType: '' }
    })

    const engine = new CloudSyncEngine(adapter)
    const res = await engine.syncNow({
      enabled: true,
      mode: 'webdav',
      serverUrl: '',
      token: '',
      webdavUrl: 'https://dav.example.com/reminnote',
      webdavUsername: 'u',
      webdavPassword: 'p',
      deviceId: 'dev-1'
    })
    expect(res.ok).toBe(false)
    expect(appliedBundles).toHaveLength(0)
  })

  it('WebDAV 遇到 412 冲突时携带新 ETag 重拉并重试成功', async () => {
    let getCount = 0
    let putCount = 0
    const ifMatches: Array<string | undefined> = []

    const { adapter, appliedBundles } = makeAdapter(async (req) => {
      if (req.method === 'MKCOL') return { ok: true, status: 201, etag: null, contentType: '' }
      if (req.method === 'GET') {
        getCount += 1
        return {
          ok: true,
          status: 200,
          etag: getCount === 1 ? '"e1"' : '"e2"',
          contentType: 'application/json',
          text: JSON.stringify({
            version: 1,
            updatedAt: 1000 + getCount,
            bundle: createEmptySyncBundle(),
            attachments: []
          })
        }
      }
      if (req.method === 'PUT') {
        putCount += 1
        ifMatches.push(req.headers?.['If-Match'])
        if (putCount === 1) return { ok: false, status: 412, etag: null, contentType: '' }
        return { ok: true, status: 200, etag: '"e3"', contentType: '' }
      }
      return { ok: false, status: 404, etag: null, contentType: '' }
    })

    const engine = new CloudSyncEngine(adapter)
    const res = await engine.syncNow({
      enabled: true,
      mode: 'webdav',
      serverUrl: '',
      token: '',
      webdavUrl: 'https://dav.example.com/reminnote',
      webdavUsername: 'u',
      webdavPassword: 'p',
      deviceId: 'dev-1'
    })
    expect(res.ok).toBe(true)
    expect(getCount).toBe(2)
    expect(putCount).toBe(2)
    expect(ifMatches).toEqual(['"e1"', '"e2"'])
    expect(appliedBundles).toHaveLength(1)
  })

  it('WebDAV 412 重试时保留远端并发新增的附件列表并补拉', async () => {
    let getCount = 0
    let putCount = 0
    const putBodies: string[] = []
    const { adapter, writtenFiles } = makeAdapter(async (req) => {
      if (req.method === 'MKCOL') return { ok: true, status: 201, etag: null, contentType: '' }
      if (req.method === 'GET' && req.url.endsWith('sync-state.json')) {
        getCount += 1
        return {
          ok: true,
          status: 200,
          etag: getCount === 1 ? '"e1"' : '"e2"',
          contentType: 'application/json',
          text: JSON.stringify({
            version: 1,
            updatedAt: 1000 + getCount,
            bundle: createEmptySyncBundle(),
            attachments: getCount === 1 ? [] : ['remote-new.png']
          })
        }
      }
      if (req.method === 'GET' && req.url.endsWith('remote-new.png')) {
        return { ok: true, status: 200, etag: null, contentType: 'image/png', bytes: PNG_MAGIC }
      }
      if (req.method === 'PUT' && req.url.endsWith('sync-state.json')) {
        putCount += 1
        if (putCount === 1) return { ok: false, status: 412, etag: null, contentType: '' }
        putBodies.push(req.bodyText || '')
        return { ok: true, status: 200, etag: '"e3"', contentType: '' }
      }
      return { ok: false, status: 404, etag: null, contentType: '' }
    })

    const engine = new CloudSyncEngine(adapter)
    const res = await engine.syncNow({
      enabled: true,
      mode: 'webdav',
      serverUrl: '',
      token: '',
      webdavUrl: 'https://dav.example.com/reminnote',
      webdavUsername: 'u',
      webdavPassword: 'p',
      deviceId: 'dev-1'
    })
    expect(res.ok).toBe(true)
    expect(JSON.parse(putBodies[0]).attachments).toContain('remote-new.png')
    expect(writtenFiles.has('remote-new.png')).toBe(true)
  })

  it('WebDAV 遇到非 JSON 损坏响应时直接报错中止', async () => {
    const { adapter, appliedBundles } = makeAdapter(async (req) => {
      if (req.method === 'MKCOL') return { ok: true, status: 201, etag: null, contentType: '' }
      return { ok: true, status: 200, etag: null, contentType: 'text/html', text: '<html>bad</html>' }
    })
    const engine = new CloudSyncEngine(adapter)
    const res = await engine.syncNow({
      enabled: true,
      mode: 'webdav',
      serverUrl: '',
      token: '',
      webdavUrl: 'https://dav.example.com/reminnote',
      webdavUsername: 'u',
      webdavPassword: 'p',
      deviceId: 'dev-1'
    })
    expect(res.ok).toBe(false)
    expect(appliedBundles).toHaveLength(0)
  })

  it('Server 模式在 remoteAttachments 为空数组时跳过拉取，并拒绝魔数非法的附件', async () => {
    const requestedUrls: string[] = []
    const { adapter, writtenFiles } = makeAdapter(async (req) => {
      requestedUrls.push(req.url)
      if (req.url.endsWith('/api/sync')) {
        return {
          ok: true,
          status: 200,
          etag: null,
          contentType: 'application/json',
          text: JSON.stringify({
            serverTime: 1700000000000,
            cursor: 5,
            changes: {
              ...createEmptySyncBundle(),
              tasks: [
                {
                  id: 't1',
                  title: '带图任务',
                  kind: 'anytime',
                  workDate: '2027-01-03',
                  startTime: null,
                  endTime: null,
                  repeatRule: 'none',
                  urgent: false,
                  imagePath: 'missing.png',
                  status: 'open',
                  sourceNoteId: null,
                  createdAt: 1000,
                  updatedAt: 1000,
                  completedAt: null
                }
              ]
            },
            missingAttachments: [],
            remoteAttachments: []
          })
        }
      }
      return { ok: false, status: 404, etag: null, contentType: '' }
    })

    const engine = new CloudSyncEngine(adapter)
    const res = await engine.syncNow({
      enabled: true,
      mode: 'server',
      serverUrl: 'https://sync.example.com',
      token: '0123456789abcdef0123456789abcdef',
      deviceId: 'dev-1'
    })
    expect(res.ok).toBe(true)
    expect(requestedUrls.some((u) => u.includes('/api/attachments/'))).toBe(false)

    // 再测试非图片魔数被拒收，有效 PNG 正常写入
    const { adapter: a2, writtenFiles: wf2 } = makeAdapter(async (req) => {
      if (req.url.endsWith('/api/sync')) {
        return {
          ok: true,
          status: 200,
          etag: null,
          contentType: 'application/json',
          text: JSON.stringify({
            serverTime: 1700000000000,
            cursor: 6,
            changes: {
              ...createEmptySyncBundle(),
              tasks: [
                {
                  id: 't1',
                  title: '坏图',
                  kind: 'anytime',
                  workDate: '2027-01-03',
                  startTime: null,
                  endTime: null,
                  repeatRule: 'none',
                  urgent: false,
                  imagePath: 'bad.png',
                  status: 'open',
                  sourceNoteId: null,
                  createdAt: 1000,
                  updatedAt: 1000,
                  completedAt: null
                },
                {
                  id: 't2',
                  title: '好图',
                  kind: 'anytime',
                  workDate: '2027-01-03',
                  startTime: null,
                  endTime: null,
                  repeatRule: 'none',
                  urgent: false,
                  imagePath: 'good.png',
                  status: 'open',
                  sourceNoteId: null,
                  createdAt: 1000,
                  updatedAt: 1000,
                  completedAt: null
                }
              ]
            },
            missingAttachments: [],
            remoteAttachments: ['bad.png', 'good.png']
          })
        }
      }
      if (req.url.endsWith('/bad.png')) {
        return {
          ok: true,
          status: 200,
          etag: null,
          contentType: 'image/png',
          bytes: new TextEncoder().encode('not-an-image')
        }
      }
      return { ok: true, status: 200, etag: null, contentType: 'image/png', bytes: PNG_MAGIC }
    })
    const engine2 = new CloudSyncEngine(a2)
    await engine2.syncNow({
      enabled: true,
      mode: 'server',
      serverUrl: 'https://sync.example.com',
      token: '0123456789abcdef0123456789abcdef',
      deviceId: 'dev-1'
    })
    expect(writtenFiles.size).toBe(0)
    expect(wf2.has('bad.png')).toBe(false)
    expect(wf2.has('good.png')).toBe(true)
  })

  it('Server 模式检测到时钟回拨（prevPushAt > now）时全量推送防漏单', async () => {
    const exportSpy = vi.fn(async (_since: number) => createEmptySyncBundle())
    const { adapter, settings } = makeAdapter(
      async () => ({
        ok: true,
        status: 200,
        etag: null,
        contentType: 'application/json',
        text: JSON.stringify({
          serverTime: 1700000000000,
          cursor: 1,
          changes: createEmptySyncBundle(),
          missingAttachments: [],
          remoteAttachments: []
        })
      }),
      { exportSyncBundleSince: exportSpy }
    )
    settings.set('cloudSyncLastPushAt', '1700009999999')
    const engine = new CloudSyncEngine(adapter)
    const [r1, r2] = await Promise.all([
      engine.syncNow({
        enabled: true,
        mode: 'server',
        serverUrl: 'https://sync.example.com',
        token: '0123456789abcdef0123456789abcdef',
        deviceId: 'dev-1'
      }),
      engine.syncNow({
        enabled: true,
        mode: 'server',
        serverUrl: 'https://sync.example.com',
        token: '0123456789abcdef0123456789abcdef',
        deviceId: 'dev-1'
      })
    ])
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
    // 单飞互斥：仅执行一次 export
    expect(exportSpy).toHaveBeenCalledTimes(1)
    expect(exportSpy).toHaveBeenCalledWith(0)
  })
})
