import type { AnimeItem, NoteItem, TaskItem } from './types'

export type SyncEntityType = 'task' | 'note' | 'anime'

export type SyncTombstone = {
  entityType: SyncEntityType
  entityId: string
  deletedAt: number
}

/**
 * 跨端同步设置白名单：仅同步业务/日程/追番相关逻辑设置。
 * 严格排除桌面皮肤、AI 娘桌宠、反重力额度、Kazumi 本机路径、本地 Bridge 等设备私有项。
 */
export const SYNC_ALLOWED_SETTING_KEYS = [
  'dayBoundaryHour',
  'quietEnabled',
  'quietStart',
  'quietEnd',
  'allDayReminderIntervalHours',
  'allDayEvePreviewEnabled',
  'allDayMutedWorkDate',
  'bangumiUsername',
  'bangumiSyncTypes'
] as const

export type SyncAllowedSettingKey = (typeof SYNC_ALLOWED_SETTING_KEYS)[number]

const ALLOWED_SETTING_SET = new Set<string>(SYNC_ALLOWED_SETTING_KEYS)

export type SyncSettingEntry = {
  key: SyncAllowedSettingKey
  value: string
  updatedAt: number
}

export type SyncBundle = {
  tasks: TaskItem[]
  notes: NoteItem[]
  anime: AnimeItem[]
  tombstones: SyncTombstone[]
  settings: SyncSettingEntry[]
}

export type SyncPushRequest = {
  deviceId: string
  cursor: number
  changes: SyncBundle
  attachmentsPresent?: string[]
}

export type SyncPushResponse = {
  serverTime: number
  cursor: number
  changes: SyncBundle
  missingAttachments: string[]
  remoteAttachments: string[]
}

export type SyncPairingPayload =
  | {
      v: 1
      mode?: 'server'
      serverUrl: string
      token: string
    }
  | {
      v: 2
      mode: 'server'
      serverUrl: string
      token: string
    }
  | {
      v: 2
      mode: 'webdav'
      webdavUrl: string
      webdavUsername: string
      webdavPassword: string
    }

export type WebDavSyncDocument = {
  version: 1
  updatedAt: number
  bundle: SyncBundle
  attachments: string[]
}

const ATTACHMENT_FILE_RE = /^[a-zA-Z0-9._-]{1,128}$/

export function createEmptySyncBundle(): SyncBundle {
  return {
    tasks: [],
    notes: [],
    anime: [],
    tombstones: [],
    settings: []
  }
}

export function isSyncAllowedSettingKey(key: string): key is SyncAllowedSettingKey {
  return ALLOWED_SETTING_SET.has(key)
}

export function isSafeAttachmentFileName(fileName: string | null | undefined): fileName is string {
  if (!fileName || typeof fileName !== 'string') return false
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) return false
  return ATTACHMENT_FILE_RE.test(fileName)
}

/**
 * 收集一批任务与闪念中引用的合法附件文件名（去重）。
 */
export function collectReferencedAttachments(
  tasks: Array<{ imagePath?: string | null }>,
  notes: Array<{ imagePath?: string | null }>
): string[] {
  const out = new Set<string>()
  for (const t of tasks) {
    if (isSafeAttachmentFileName(t.imagePath)) out.add(t.imagePath)
  }
  for (const n of notes) {
    if (isSafeAttachmentFileName(n.imagePath)) out.add(n.imagePath)
  }
  return Array.from(out)
}

export const MAX_SYNC_ATTACHMENT_BYTES = 15 * 1024 * 1024

export type DetectedImageMagic = {
  ext: '.png' | '.jpg' | '.webp' | '.gif'
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
}

export function detectImageMagic(bytes: Uint8Array): DetectedImageMagic | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' }
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { ext: '.webp', mime: 'image/webp' }
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) {
    return { ext: '.gif', mime: 'image/gif' }
  }
  return null
}

export function isValidImageMagicBytes(bytes: Uint8Array): boolean {
  return detectImageMagic(bytes) !== null
}

export function isLocalOrLanHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local')) return true
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h)
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true
  return false
}

/**
 * 规范化同步服务地址：公网地址强制 https://，本地回环及局域网地址（如 NAS WebDAV）允许 http://。
 */
export function normalizeSyncServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    if (parsed.protocol === 'http:' && !isLocalOrLanHost(parsed.hostname)) return ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/**
 * 编码跨端配对码（兼容自建服务器与 WebDAV 免服务器双模式）。
 */
export function encodeSyncPairingCode(serverUrl: string, token: string): string {
  const normalizedUrl = normalizeSyncServerUrl(serverUrl)
  const cleanToken = token.trim()
  if (!normalizedUrl || !cleanToken) return ''
  const payload: SyncPairingPayload = {
    v: 2,
    mode: 'server',
    serverUrl: normalizedUrl,
    token: cleanToken
  }
  return encodePairingObject(payload)
}

export function encodeWebDavPairingCode(
  webdavUrl: string,
  webdavUsername: string,
  webdavPassword: string
): string {
  const normalizedUrl = normalizeSyncServerUrl(webdavUrl)
  const user = webdavUsername.trim()
  const pass = webdavPassword
  if (!normalizedUrl || !user || !pass) return ''
  const payload: SyncPairingPayload = {
    v: 2,
    mode: 'webdav',
    webdavUrl: normalizedUrl,
    webdavUsername: user,
    webdavPassword: pass
  }
  return encodePairingObject(payload)
}

function encodePairingObject(payload: SyncPairingPayload): string {
  const json = JSON.stringify(payload)
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return `RNPAIR:${btoa(binary)}`
}

/**
 * 解析手机端粘贴的配对码（向后兼容 v1 server 格式）。
 */
export function decodeSyncPairingCode(raw: string): SyncPairingPayload | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    let json = trimmed
    if (trimmed.startsWith('RNPAIR:')) {
      const b64 = trimmed.slice('RNPAIR:'.length).trim()
      const binary = atob(b64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      json = new TextDecoder().decode(bytes)
    }
    const obj = JSON.parse(json) as Record<string, unknown>
    if (obj.mode === 'webdav') {
      const webdavUrl =
        typeof obj.webdavUrl === 'string' ? normalizeSyncServerUrl(obj.webdavUrl) : ''
      const webdavUsername =
        typeof obj.webdavUsername === 'string' ? obj.webdavUsername.trim() : ''
      const webdavPassword = typeof obj.webdavPassword === 'string' ? obj.webdavPassword : ''
      if (!webdavUrl || !webdavUsername || !webdavPassword) return null
      return { v: 2, mode: 'webdav', webdavUrl, webdavUsername, webdavPassword }
    }
    const serverUrl = typeof obj.serverUrl === 'string' ? normalizeSyncServerUrl(obj.serverUrl) : ''
    const token = typeof obj.token === 'string' ? obj.token.trim() : ''
    if (!serverUrl || token.length < 16) return null
    return { v: 2, mode: 'server', serverUrl, token }
  } catch {
    return null
  }
}

/**
 * UTF-8 安全的 HTTP Basic Auth 头生成（供 WebDAV 鉴权）。
 */
export function buildBasicAuthHeader(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return `Basic ${btoa(binary)}`
}

/**
 * 合并本地全量数据与远端 WebDAV 快照文档，输出待写回的完整快照与需上传/下载的附件清单。
 */
export function mergeWebDavDocuments(
  localBundle: SyncBundle,
  localAttachments: string[],
  remoteDoc: Partial<WebDavSyncDocument> | null,
  nowMs: number = Date.now()
): {
  mergedDoc: WebDavSyncDocument
  attachmentsToUpload: string[]
  attachmentsToDownload: string[]
} {
  const remoteBundle = remoteDoc?.bundle ?? createEmptySyncBundle()
  const tombstones = mergeTombstones(localBundle.tombstones ?? [], remoteBundle.tombstones ?? [])
  const tasks = mergeSyncTasks(localBundle.tasks ?? [], remoteBundle.tasks ?? [], tombstones, nowMs)
  const notes = mergeSyncNotes(localBundle.notes ?? [], remoteBundle.notes ?? [], tombstones)
  const anime = mergeSyncAnime(localBundle.anime ?? [], remoteBundle.anime ?? [], tombstones)
  const settings = mergeSyncSettings(localBundle.settings ?? [], remoteBundle.settings ?? [])

  const localAttachSet = new Set(localAttachments.filter(isSafeAttachmentFileName))
  const remoteAttachSet = new Set(
    (Array.isArray(remoteDoc?.attachments) ? remoteDoc!.attachments : []).filter(
      isSafeAttachmentFileName
    )
  )
  const referenced = collectReferencedAttachments(tasks.merged, notes.merged)

  const attachmentsToUpload: string[] = []
  const attachmentsToDownload: string[] = []
  const allAttachSet = new Set<string>([...remoteAttachSet])

  for (const name of referenced) {
    const hasLocal = localAttachSet.has(name)
    const hasRemote = remoteAttachSet.has(name)
    if (hasLocal && !hasRemote) {
      attachmentsToUpload.push(name)
      allAttachSet.add(name)
    } else if (!hasLocal && hasRemote) {
      attachmentsToDownload.push(name)
    } else if (hasLocal) {
      allAttachSet.add(name)
    }
  }

  return {
    mergedDoc: {
      version: 1,
      updatedAt: nowMs,
      bundle: {
        tasks: tasks.merged,
        notes: notes.merged,
        anime: anime.merged,
        tombstones,
        settings
      },
      attachments: Array.from(allAttachSet).sort()
    },
    attachmentsToUpload,
    attachmentsToDownload
  }
}

export function buildTombstoneMap(tombstones: SyncTombstone[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const t of tombstones) {
    if (!t.entityId) continue
    const key = `${t.entityType}:${t.entityId}`
    const prev = map.get(key)
    if (prev === undefined || t.deletedAt > prev) {
      map.set(key, t.deletedAt)
    }
  }
  return map
}

export function mergeTombstones(local: SyncTombstone[], remote: SyncTombstone[]): SyncTombstone[] {
  const map = new Map<string, SyncTombstone>()
  for (const entry of [...local, ...remote]) {
    if (!entry.entityId) continue
    const key = `${entry.entityType}:${entry.entityId}`
    const prev = map.get(key)
    if (!prev || entry.deletedAt > prev.deletedAt) {
      map.set(key, {
        entityType: entry.entityType,
        entityId: entry.entityId,
        deletedAt: entry.deletedAt
      })
    }
  }
  return Array.from(map.values())
}

function isDeletedByTombstone(
  entityType: SyncEntityType,
  entityId: string,
  updatedAt: number,
  tombstones: Map<string, number>
): boolean {
  const deletedAt = tombstones.get(`${entityType}:${entityId}`)
  return deletedAt !== undefined && deletedAt >= updatedAt
}

/**
 * 防止双端离线同时勾选重复任务后在下一工作日生成两条相同的未完成任务。
 * 保留 createdAt 最早（相同时取字典序较小 id）的一条，其余标记 status='dismissed' 并刷新 updatedAt。
 */
export function dedupeRepeatOpenTasks(
  tasks: TaskItem[],
  nowMs: number = Date.now()
): { tasks: TaskItem[]; dismissedIds: string[] } {
  const groups = new Map<string, TaskItem[]>()
  for (const t of tasks) {
    if (t.status !== 'open' || t.repeatRule === 'none') continue
    const key = `${t.workDate}\u0000${t.title.trim()}\u0000${t.startTime ?? ''}\u0000${t.repeatRule}`
    const arr = groups.get(key)
    if (arr) arr.push(t)
    else groups.set(key, [t])
  }

  const dismissedSet = new Set<string>()
  for (const group of groups.values()) {
    if (group.length <= 1) continue
    group.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt
      return a.id.localeCompare(b.id)
    })
    for (let i = 1; i < group.length; i++) {
      dismissedSet.add(group[i].id)
    }
  }

  if (dismissedSet.size === 0) {
    return { tasks: tasks.slice(), dismissedIds: [] }
  }

  const nextTasks = tasks.map((t) =>
    dismissedSet.has(t.id)
      ? {
          ...t,
          status: 'dismissed' as const,
          updatedAt: Math.max(t.updatedAt, nowMs)
        }
      : t
  )
  return { tasks: nextTasks, dismissedIds: Array.from(dismissedSet) }
}

/**
 * 按 LWW + Tombstone 合并任务集合，并对重复开放任务自动去重。
 */
export function mergeSyncTasks(
  local: TaskItem[],
  remote: TaskItem[],
  tombstones: SyncTombstone[],
  nowMs: number = Date.now()
): { merged: TaskItem[]; deletedIds: string[]; dismissedDuplicateIds: string[] } {
  const tombMap = buildTombstoneMap(tombstones)
  const map = new Map<string, TaskItem>()
  const deletedIds = new Set<string>()

  const consider = (item: TaskItem): void => {
    if (isDeletedByTombstone('task', item.id, item.updatedAt, tombMap)) {
      deletedIds.add(item.id)
      map.delete(item.id)
      return
    }
    const prev = map.get(item.id)
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(item.id, item)
    } else if (item.updatedAt === prev.updatedAt) {
      // 同一时间戳下优先采用已完成/已忽略态，防止双端同毫秒操作时丢失打卡结果
      if (prev.status === 'open' && item.status !== 'open') {
        map.set(item.id, item)
      }
    }
  }

  for (const item of local) consider(item)
  for (const item of remote) consider(item)

  const deduped = dedupeRepeatOpenTasks(Array.from(map.values()), nowMs)
  return {
    merged: deduped.tasks,
    deletedIds: Array.from(deletedIds),
    dismissedDuplicateIds: deduped.dismissedIds
  }
}

/**
 * 按 LWW + Tombstone 合并灵感箱记录。
 */
export function mergeSyncNotes(
  local: NoteItem[],
  remote: NoteItem[],
  tombstones: SyncTombstone[]
): { merged: NoteItem[]; deletedIds: string[] } {
  const tombMap = buildTombstoneMap(tombstones)
  const map = new Map<string, NoteItem>()
  const deletedIds = new Set<string>()

  const consider = (item: NoteItem): void => {
    if (isDeletedByTombstone('note', item.id, item.updatedAt, tombMap)) {
      deletedIds.add(item.id)
      map.delete(item.id)
      return
    }
    const prev = map.get(item.id)
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(item.id, item)
    }
  }

  for (const item of local) consider(item)
  for (const item of remote) consider(item)

  return { merged: Array.from(map.values()), deletedIds: Array.from(deletedIds) }
}

/**
 * 按 LWW + Tombstone 合并追番订阅（同 bgmSubjectId 冲突时优先保留更新更晚的一条）。
 */
export function mergeSyncAnime(
  local: AnimeItem[],
  remote: AnimeItem[],
  tombstones: SyncTombstone[]
): { merged: AnimeItem[]; deletedIds: string[] } {
  const tombMap = buildTombstoneMap(tombstones)
  const map = new Map<string, AnimeItem>()
  const deletedIds = new Set<string>()

  const consider = (item: AnimeItem): void => {
    if (isDeletedByTombstone('anime', item.id, item.updatedAt, tombMap)) {
      deletedIds.add(item.id)
      map.delete(item.id)
      return
    }
    const prev = map.get(item.id)
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(item.id, item)
    }
  }

  for (const item of local) consider(item)
  for (const item of remote) consider(item)

  // 二次归并：同一 bgmSubjectId 若离线在双端产生不同 id，保留更新时间更晚（进度更高）的一条
  const bySubject = new Map<number, AnimeItem>()
  const noSubject: AnimeItem[] = []
  for (const item of map.values()) {
    const sid = item.bgmSubjectId
    if (typeof sid !== 'number' || !Number.isFinite(sid) || sid <= 0) {
      noSubject.push(item)
      continue
    }
    const prev = bySubject.get(sid)
    if (
      !prev ||
      item.updatedAt > prev.updatedAt ||
      (item.updatedAt === prev.updatedAt && item.watchedEp > prev.watchedEp) ||
      (item.updatedAt === prev.updatedAt && item.watchedEp === prev.watchedEp && item.id > prev.id)
    ) {
      if (prev) deletedIds.add(prev.id)
      bySubject.set(sid, item)
    } else {
      deletedIds.add(item.id)
    }
  }

  return { merged: [...bySubject.values(), ...noSubject], deletedIds: Array.from(deletedIds) }
}

/**
 * 按 LWW + 白名单过滤合并同步设置。
 */
export function mergeSyncSettings(
  local: SyncSettingEntry[],
  remote: SyncSettingEntry[]
): SyncSettingEntry[] {
  const map = new Map<SyncAllowedSettingKey, SyncSettingEntry>()
  for (const entry of [...local, ...remote]) {
    if (!isSyncAllowedSettingKey(entry.key)) continue
    const prev = map.get(entry.key)
    if (!prev || entry.updatedAt > prev.updatedAt) {
      map.set(entry.key, {
        key: entry.key,
        value: String(entry.value),
        updatedAt: entry.updatedAt
      })
    }
  }
  return Array.from(map.values())
}
