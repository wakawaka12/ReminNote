import { describe, expect, it } from 'vitest'
import {
  SYNC_ALLOWED_SETTING_KEYS,
  buildBasicAuthHeader,
  decodeSyncPairingCode,
  dedupeRepeatOpenTasks,
  detectImageMagic,
  encodeSyncPairingCode,
  encodeWebDavPairingCode,
  isSafeAttachmentFileName,
  isValidImageMagicBytes,
  mergeSyncAnime,
  mergeSyncNotes,
  mergeSyncSettings,
  mergeSyncTasks,
  mergeTombstones,
  mergeWebDavDocuments,
  normalizeSyncServerUrl,
  type SyncSettingEntry
} from '../sync'
import { buildKazumiDeepLink } from '../kazumiLink'
import type { AnimeItem, NoteItem, TaskItem } from '../types'

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't-1',
    title: '吃维生素',
    kind: 'time',
    workDate: '2027-01-03',
    startTime: '12:30',
    endTime: null,
    repeatRule: 'daily',
    urgent: false,
    imagePath: null,
    status: 'open',
    sourceNoteId: null,
    createdAt: 1000,
    updatedAt: 1000,
    completedAt: null,
    ...overrides
  }
}

function makeNote(overrides: Partial<NoteItem> = {}): NoteItem {
  return {
    id: 'n-1',
    content: '闪念测试',
    url: null,
    imagePath: null,
    status: 'active',
    archivedMdPath: null,
    promotedTaskId: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides
  }
}

function makeAnime(overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id: 'bgm-400602',
    bgmSubjectId: 400602,
    title: '葬送的芙莉莲',
    posterKey: 'frieren',
    posterUrl: null,
    mode: 'airing',
    collectionStatus: 'watching',
    airDate: '2023-09-29',
    weekday: 5,
    airTime: '23:00',
    subOffsetMin: 60,
    currentEp: 10,
    watchedEp: 5,
    totalEp: 28,
    score: 8.8,
    rank: 20,
    userRate: null,
    pinned: false,
    updatedAt: 1000,
    ...overrides
  }
}

describe('shared/sync', () => {
  it('merges tasks with LWW and prefers non-open status on tie', () => {
    const local = [makeTask({ id: 't-1', title: '旧标题', updatedAt: 1000 })]
    const remote = [makeTask({ id: 't-1', title: '新标题', updatedAt: 2000 })]
    const res = mergeSyncTasks(local, remote, [])
    expect(res.merged).toHaveLength(1)
    expect(res.merged[0]?.title).toBe('新标题')

    const tie = mergeSyncTasks(
      [makeTask({ id: 't-2', status: 'open', updatedAt: 3000 })],
      [makeTask({ id: 't-2', status: 'done', completedAt: 3000, updatedAt: 3000 })],
      []
    )
    expect(tie.merged[0]?.status).toBe('done')
  })

  it('prevents tombstone resurrection for tasks, notes, and anime', () => {
    const tombstones = mergeTombstones(
      [{ entityType: 'anime', entityId: 'bgm-400602', deletedAt: 2000 }],
      [{ entityType: 'task', entityId: 't-1', deletedAt: 2000 }]
    )
    const animeRes = mergeSyncAnime(
      [makeAnime({ updatedAt: 1500 })],
      [makeAnime({ updatedAt: 2000 })],
      tombstones
    )
    expect(animeRes.merged).toHaveLength(0)
    expect(animeRes.deletedIds).toEqual(['bgm-400602'])

    // 更新时间晚于删除墓碑时允许重新订阅复活
    const reAdded = mergeSyncAnime([makeAnime({ updatedAt: 2500 })], [], tombstones)
    expect(reAdded.merged).toHaveLength(1)

    const noteRes = mergeSyncNotes(
      [makeNote({ updatedAt: 1000 })],
      [makeNote({ updatedAt: 1500 })],
      [{ entityType: 'note', entityId: 'n-1', deletedAt: 1500 }]
    )
    expect(noteRes.merged).toHaveLength(0)
    expect(noteRes.deletedIds).toEqual(['n-1'])
  })

  it('deduplicates repeat open tasks generated offline on both devices', () => {
    const tasks = [
      makeTask({ id: 't-b', createdAt: 2000, updatedAt: 2000 }),
      makeTask({ id: 't-a', createdAt: 1500, updatedAt: 1500 }),
      makeTask({ id: 't-diff', title: '喝水', startTime: '09:00', createdAt: 1800, updatedAt: 1800 }),
      makeTask({ id: 't-done', status: 'done', createdAt: 1000, updatedAt: 1000 })
    ]
    const res = dedupeRepeatOpenTasks(tasks, 5000)
    const byId = new Map(res.tasks.map((t) => [t.id, t]))
    expect(byId.get('t-a')?.status).toBe('open')
    expect(byId.get('t-b')?.status).toBe('dismissed')
    expect(byId.get('t-b')?.updatedAt).toBe(5000)
    expect(byId.get('t-diff')?.status).toBe('open')
    expect(byId.get('t-done')?.status).toBe('done')
    expect(res.dismissedIds).toEqual(['t-b'])
  })

  it('filters settings strictly by whitelist and applies LWW', () => {
    const local: SyncSettingEntry[] = [
      { key: 'dayBoundaryHour', value: '4', updatedAt: 1000 },
      { key: 'quietStart', value: '23:30', updatedAt: 2000 }
    ]
    const remote = [
      { key: 'dayBoundaryHour', value: '5', updatedAt: 3000 },
      { key: 'petSkinId', value: 'cat', updatedAt: 9999 },
      { key: 'skin', value: 'mica', updatedAt: 9999 }
    ] as unknown as SyncSettingEntry[]

    const merged = mergeSyncSettings(local, remote)
    expect(merged.map((s) => s.key).sort()).toEqual(['dayBoundaryHour', 'quietStart'])
    expect(merged.find((s) => s.key === 'dayBoundaryHour')?.value).toBe('5')
    expect(SYNC_ALLOWED_SETTING_KEYS).not.toContain('petSkinId')
    expect(SYNC_ALLOWED_SETTING_KEYS).not.toContain('kazumiPath')
  })

  it('validates attachment filenames strictly against traversal', () => {
    expect(isSafeAttachmentFileName('img-1735800000_abc.png')).toBe(true)
    expect(isSafeAttachmentFileName('../secret.sqlite')).toBe(false)
    expect(isSafeAttachmentFileName('sub/img.png')).toBe(false)
    expect(isSafeAttachmentFileName('sub\\img.png')).toBe(false)
    expect(isSafeAttachmentFileName('')).toBe(false)
  })

  it('round-trips sync pairing codes for server and webdav', () => {
    const token = 'a'.repeat(64)
    const code = encodeSyncPairingCode('https://sync.example.com/reminnote-sync/', token)
    expect(code.startsWith('RNPAIR:')).toBe(true)
    expect(decodeSyncPairingCode(code)).toEqual({
      v: 2,
      mode: 'server',
      serverUrl: 'https://sync.example.com/reminnote-sync',
      token
    })

    const davCode = encodeWebDavPairingCode(
      'https://dav.jianguoyun.com/dav/ReminNote/',
      'user@example.com',
      'app-secret-pass'
    )
    expect(decodeSyncPairingCode(davCode)).toEqual({
      v: 2,
      mode: 'webdav',
      webdavUrl: 'https://dav.jianguoyun.com/dav/ReminNote',
      webdavUsername: 'user@example.com',
      webdavPassword: 'app-secret-pass'
    })

    expect(buildBasicAuthHeader('u', 'p')).toBe('Basic dTpw')
    expect(decodeSyncPairingCode('bad-code')).toBeNull()
  })

  it('merges WebDAV snapshot documents and computes attachment diffs', () => {
    const localBundle = {
      tasks: [makeTask({ id: 't-local', imagePath: 'local.png', updatedAt: 2000 })],
      notes: [],
      anime: [makeAnime({ id: 'bgm-1', updatedAt: 1000 })],
      tombstones: [{ entityType: 'anime' as const, entityId: 'bgm-old', deletedAt: 3000 }],
      settings: [{ key: 'dayBoundaryHour' as const, value: '4', updatedAt: 2000 }]
    }
    const remoteDoc = {
      version: 1 as const,
      updatedAt: 2500,
      bundle: {
        tasks: [makeTask({ id: 't-remote', title: '远端任务', imagePath: 'remote.png', updatedAt: 2500 })],
        notes: [makeNote({ id: 'n-remote', updatedAt: 2500 })],
        anime: [makeAnime({ id: 'bgm-old', updatedAt: 2000 })],
        tombstones: [],
        settings: [{ key: 'dayBoundaryHour' as const, value: '5', updatedAt: 3000 }]
      },
      attachments: ['remote.png']
    }

    const res = mergeWebDavDocuments(localBundle, ['local.png'], remoteDoc, 4000)
    expect(res.mergedDoc.bundle.tasks.map((t) => t.id).sort()).toEqual(['t-local', 't-remote'])
    expect(res.mergedDoc.bundle.anime.map((a) => a.id)).toEqual(['bgm-1'])
    expect(res.mergedDoc.bundle.settings.find((s) => s.key === 'dayBoundaryHour')?.value).toBe('5')
    expect(res.attachmentsToUpload).toEqual(['local.png'])
    expect(res.attachmentsToDownload).toEqual(['remote.png'])
    expect(res.mergedDoc.attachments.sort()).toEqual(['local.png', 'remote.png'])
  })

  it('builds kazumi deep links via shared module', () => {
    expect(buildKazumiDeepLink({ bgmSubjectId: 400602, title: '芙莉莲' })).toBe(
      'kazumi://bangumi/400602'
    )
    expect(buildKazumiDeepLink({ title: '胆大党' })).toBe(
      'kazumi://search?query=%E8%83%86%E5%A4%A7%E5%85%9A'
    )
    expect(buildKazumiDeepLink({})).toBeNull()
  })

  it('mergeSyncAnime 按正数 bgmSubjectId 去重并保留较新记录', () => {
    const older = makeAnime({
      id: 'local-1',
      bgmSubjectId: 400602,
      title: '旧标题',
      updatedAt: 1000
    })
    const newer = makeAnime({
      id: 'remote-9',
      bgmSubjectId: 400602,
      title: '新标题',
      updatedAt: 2000
    })
    const merged = mergeSyncAnime([older], [newer], [])
    expect(merged.merged).toHaveLength(1)
    expect(merged.merged[0].title).toBe('新标题')
  })

  it('normalizeSyncServerUrl 拒绝公网 http 但允许 https 与本地/局域网 http', () => {
    expect(normalizeSyncServerUrl('http://example.com')).toBe('')
    expect(normalizeSyncServerUrl('https://example.com/')).toBe('https://example.com')
    expect(normalizeSyncServerUrl('http://192.168.1.10:8787/')).toBe('http://192.168.1.10:8787')
    expect(normalizeSyncServerUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787')
  })

  it('detectImageMagic 准确识别 PNG/JPEG/WEBP/GIF 并拒绝伪造与截断字节', () => {
    expect(detectImageMagic(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({
      ext: '.png',
      mime: 'image/png'
    })
    expect(detectImageMagic(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
      ext: '.jpg',
      mime: 'image/jpeg'
    })
    expect(
      detectImageMagic(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))
    ).toEqual({ ext: '.webp', mime: 'image/webp' })
    expect(detectImageMagic(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toEqual({
      ext: '.gif',
      mime: 'image/gif'
    })
    expect(detectImageMagic(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]))).toEqual({
      ext: '.gif',
      mime: 'image/gif'
    })
    expect(detectImageMagic(new Uint8Array([0x89, 0x50, 0x4e]))).toBeNull()
    expect(detectImageMagic(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e]))).toBeNull()
    expect(isValidImageMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)
    expect(isValidImageMagicBytes(new Uint8Array([0x00, 0x01, 0x02]))).toBe(false)
  })
})
