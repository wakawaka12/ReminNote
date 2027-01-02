import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { computeRollingRepeatSpawns, getNextRepeatWorkDate } from '@shared/scheduler'
import {
  buildTombstoneMap,
  collectReferencedAttachments,
  dedupeRepeatOpenTasks,
  isSyncAllowedSettingKey,
  type SyncBundle,
  type SyncEntityType,
  type SyncSettingEntry,
  type SyncTombstone
} from '@shared/sync'
import { getNativeSecrets, isAndroidNative, saveNativeSecret } from './nativeBridge'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeMode,
  NoteItem,
  TaskItem,
  TaskKind,
  TaskRepeatRule,
  UpdateTaskInput
} from '@shared/types'

export type SettingMetaRow = {
  key: string
  value: string
  updatedAt: number
}

export type AttachmentBlobRow = {
  fileName: string
  mimeType: string
  blob: Blob
  updatedAt: number
}

interface ReminNoteMobileSchema extends DBSchema {
  tasks: {
    key: string
    value: TaskItem
    indexes: { 'by-date': string; 'by-status': string }
  }
  notes: {
    key: string
    value: NoteItem
    indexes: { 'by-status': string }
  }
  anime: {
    key: string
    value: AnimeItem
  }
  tombstones: {
    key: string // `${entityType}:${entityId}`
    value: SyncTombstone
  }
  settings: {
    key: string
    value: SettingMetaRow
  }
  attachments: {
    key: string
    value: AttachmentBlobRow
  }
}

let dbPromise: Promise<IDBPDatabase<ReminNoteMobileSchema>> | null = null

export function getMobileDb(): Promise<IDBPDatabase<ReminNoteMobileSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ReminNoteMobileSchema>('reminnote-mobile-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tasks')) {
          const store = db.createObjectStore('tasks', { keyPath: 'id' })
          store.createIndex('by-date', 'workDate')
          store.createIndex('by-status', 'status')
        }
        if (!db.objectStoreNames.contains('notes')) {
          const store = db.createObjectStore('notes', { keyPath: 'id' })
          store.createIndex('by-status', 'status')
        }
        if (!db.objectStoreNames.contains('anime')) {
          db.createObjectStore('anime', { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains('tombstones')) {
          db.createObjectStore('tombstones')
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains('attachments')) {
          db.createObjectStore('attachments', { keyPath: 'fileName' })
        }
      }
    })
  }
  return dbPromise
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`
}

const SECRET_SETTING_KEYS = new Set(['bangumiToken', 'cloudSyncToken', 'cloudSyncWebdavPassword'])

export async function getSetting(key: string): Promise<string | undefined> {
  if (isAndroidNative() && SECRET_SETTING_KEYS.has(key)) {
    const secrets = await getNativeSecrets()
    if (secrets[key] !== undefined) return secrets[key]
    const db = await getMobileDb()
    const row = await db.get('settings', key)
    if (row?.value) {
      const migrated = await saveNativeSecret(key, row.value)
      if (migrated) {
        await db.delete('settings', key)
      }
      return row.value
    }
    return undefined
  }
  const db = await getMobileDb()
  const row = await db.get('settings', key)
  return row?.value
}

export async function getAllSettingsMap(): Promise<Record<string, string>> {
  const db = await getMobileDb()
  const rows = await db.getAll('settings')
  const out: Record<string, string> = {}
  const native = isAndroidNative()
  const legacyToMigrate: Array<[string, string]> = []
  for (const r of rows) {
    if (native && SECRET_SETTING_KEYS.has(r.key)) {
      if (r.value) legacyToMigrate.push([r.key, r.value])
      out[r.key] = r.value
    } else {
      out[r.key] = r.value
    }
  }
  if (native) {
    const secrets = await getNativeSecrets()
    for (const [k, v] of legacyToMigrate) {
      if (!secrets[k]) {
        const migrated = await saveNativeSecret(k, v)
        if (migrated) {
          secrets[k] = v
          await db.delete('settings', k)
        }
      } else {
        await db.delete('settings', k)
      }
    }
    for (const key of SECRET_SETTING_KEYS) {
      if (secrets[key] !== undefined) out[key] = secrets[key]
    }
  }
  return out
}

export async function setSetting(key: string, value: string, now = Date.now()): Promise<void> {
  const db = await getMobileDb()
  if (isAndroidNative() && SECRET_SETTING_KEYS.has(key)) {
    const saved = await saveNativeSecret(key, value)
    if (saved) {
      await db.delete('settings', key)
      return
    }
  }
  await db.put('settings', { key, value, updatedAt: now })
}

export async function restoreTask(task: TaskItem): Promise<void> {
  const db = await getMobileDb()
  const tx = db.transaction(['tasks', 'tombstones'], 'readwrite')
  await tx.objectStore('tasks').put({ ...task, updatedAt: Date.now() })
  await tx.objectStore('tombstones').delete(`task:${task.id}`)
  await tx.done
}

export async function listAllTasks(): Promise<TaskItem[]> {
  const db = await getMobileDb()
  return db.getAll('tasks')
}

export async function createTask(input: {
  title: string
  kind: TaskKind
  workDate: string
  startTime?: string | null
  endTime?: string | null
  repeatRule?: TaskRepeatRule
  urgent?: boolean
  imagePath?: string | null
  sourceNoteId?: string | null
}): Promise<TaskItem> {
  const now = Date.now()
  const task: TaskItem = {
    id: `t-${makeUuid()}`,
    title: input.title.trim(),
    kind: input.kind,
    workDate: input.workDate,
    startTime: input.kind === 'anytime' ? null : input.startTime ?? null,
    endTime: input.kind === 'range' ? input.endTime ?? null : null,
    repeatRule: input.repeatRule ?? 'none',
    urgent: Boolean(input.urgent),
    imagePath: input.imagePath ?? null,
    status: 'open',
    sourceNoteId: input.sourceNoteId ?? null,
    createdAt: now,
    updatedAt: now,
    completedAt: null
  }
  const db = await getMobileDb()
  await db.put('tasks', task)
  return task
}

export async function updateTask(input: UpdateTaskInput): Promise<TaskItem | null> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', input.id)
  if (!existing) return null
  const updated: TaskItem = {
    ...existing,
    title: input.title.trim(),
    kind: input.kind,
    workDate: input.workDate,
    startTime: input.kind === 'anytime' ? null : input.startTime,
    endTime: input.kind === 'range' ? input.endTime : null,
    repeatRule: input.repeatRule,
    urgent: input.urgent,
    imagePath: input.imagePath,
    updatedAt: Date.now()
  }
  await db.put('tasks', updated)
  return updated
}

export async function toggleTask(
  id: string
): Promise<{ task: TaskItem; spawnedTask: TaskItem | null } | null> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', id)
  if (!existing) return null
  const now = Date.now()
  const nextStatus = existing.status === 'done' ? 'open' : 'done'
  const updated: TaskItem = {
    ...existing,
    status: nextStatus,
    completedAt: nextStatus === 'done' ? now : null,
    updatedAt: now
  }
  await db.put('tasks', updated)

  let spawnedTask: TaskItem | null = null
  if (nextStatus === 'done') {
    const nextDate = getNextRepeatWorkDate(existing.workDate, existing.repeatRule)
    if (nextDate) {
      const all = await db.getAllFromIndex('tasks', 'by-date', nextDate)
      const dup = all.find(
        (t) =>
          t.status === 'open' &&
          t.title === existing.title &&
          (t.startTime ?? '') === (existing.startTime ?? '') &&
          t.repeatRule === existing.repeatRule
      )
      if (!dup) {
        spawnedTask = await createTask({
          title: existing.title,
          kind: existing.kind,
          workDate: nextDate,
          startTime: existing.startTime,
          endTime: existing.endTime,
          repeatRule: existing.repeatRule,
          urgent: existing.urgent,
          imagePath: existing.imagePath
        })
      }
    }
  }
  return { task: updated, spawnedTask }
}

export async function ensureRollingRepeatTasks(
  todayWorkDate: string,
  rollingDays = 7
): Promise<TaskItem[]> {
  const all = await listAllTasks()
  const spawns = computeRollingRepeatSpawns(all, todayWorkDate, rollingDays)
  if (spawns.length === 0) return []
  const created: TaskItem[] = []
  for (const s of spawns) {
    created.push(await createTask(s))
  }
  return created
}

export async function completeTaskSilently(id: string): Promise<boolean> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', id)
  if (!existing || existing.status === 'done') return false
  await toggleTask(id)
  return true
}

export async function toggleTaskUrgent(id: string): Promise<TaskItem | null> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', id)
  if (!existing) return null
  const updated: TaskItem = { ...existing, urgent: !existing.urgent, updatedAt: Date.now() }
  await db.put('tasks', updated)
  return updated
}

export async function deleteTask(id: string): Promise<boolean> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', id)
  if (!existing || existing.status === 'dismissed') return false
  await db.put('tasks', { ...existing, status: 'dismissed', updatedAt: Date.now() })
  return true
}

export async function deferTaskToDate(id: string, targetDate: string): Promise<boolean> {
  const db = await getMobileDb()
  const existing = await db.get('tasks', id)
  if (!existing || existing.status !== 'open') return false
  await db.put('tasks', { ...existing, workDate: targetDate, updatedAt: Date.now() })
  return true
}

export async function deferAllOverdueToDate(todayWorkDate: string): Promise<number> {
  const db = await getMobileDb()
  const all = await db.getAll('tasks')
  const now = Date.now()
  let count = 0
  for (const t of all) {
    if (t.status === 'open' && t.workDate < todayWorkDate) {
      await db.put('tasks', { ...t, workDate: todayWorkDate, updatedAt: now })
      count += 1
    }
  }
  return count
}

export async function listAllNotes(): Promise<NoteItem[]> {
  const db = await getMobileDb()
  return db.getAll('notes')
}

export async function createNote(input: {
  content: string
  url?: string | null
  imagePath?: string | null
}): Promise<NoteItem> {
  const now = Date.now()
  const note: NoteItem = {
    id: `n-${makeUuid()}`,
    content: input.content.trim(),
    url: input.url ?? null,
    imagePath: input.imagePath ?? null,
    status: 'active',
    archivedMdPath: null,
    promotedTaskId: null,
    createdAt: now,
    updatedAt: now
  }
  const db = await getMobileDb()
  await db.put('notes', note)
  return note
}

export async function updateNoteStatus(
  id: string,
  status: NoteItem['status'],
  extra?: Partial<Pick<NoteItem, 'promotedTaskId' | 'archivedMdPath'>>
): Promise<NoteItem | null> {
  const db = await getMobileDb()
  const existing = await db.get('notes', id)
  if (!existing) return null
  const updated: NoteItem = {
    ...existing,
    status,
    ...extra,
    updatedAt: Date.now()
  }
  await db.put('notes', updated)
  return updated
}

export async function listAllAnime(): Promise<AnimeItem[]> {
  const db = await getMobileDb()
  return db.getAll('anime')
}

export async function upsertAnime(item: AnimeItem): Promise<void> {
  const db = await getMobileDb()
  await db.delete('tombstones', `anime:${item.id}`)
  await db.put('anime', item)
}

export async function upsertAnimeBatch(items: AnimeItem[]): Promise<void> {
  if (items.length === 0) return
  const db = await getMobileDb()
  const tx = db.transaction(['anime', 'tombstones'], 'readwrite')
  for (const item of items) {
    await tx.objectStore('tombstones').delete(`anime:${item.id}`)
    await tx.objectStore('anime').put(item)
  }
  await tx.done
}

export async function patchAnime(
  id: string,
  patch: Partial<{
    mode: AnimeMode
    collectionStatus: AnimeCollectionStatus
    weekday: number
    airTime: string
    subOffsetMin: number
    currentEp: number
    watchedEp: number
    pinned: boolean
  }>
): Promise<AnimeItem | null> {
  const db = await getMobileDb()
  const existing = await db.get('anime', id)
  if (!existing) return null
  const updated: AnimeItem = {
    ...existing,
    ...patch,
    updatedAt: Date.now()
  }
  if (updated.collectionStatus === 'completed' && updated.totalEp > 0) {
    updated.watchedEp = updated.totalEp
  }
  await db.put('anime', updated)
  return updated
}

export async function deleteAnime(id: string): Promise<void> {
  const db = await getMobileDb()
  const now = Date.now()
  await db.delete('anime', id)
  await db.put('tombstones', { entityType: 'anime', entityId: id, deletedAt: now }, `anime:${id}`)
}

export async function saveAttachmentBlob(fileName: string, blob: Blob): Promise<void> {
  const db = await getMobileDb()
  await db.put('attachments', {
    fileName,
    mimeType: blob.type || 'image/jpeg',
    blob,
    updatedAt: Date.now()
  })
}

export async function getAttachmentBlob(fileName: string): Promise<Blob | null> {
  const db = await getMobileDb()
  const row = await db.get('attachments', fileName)
  return row?.blob ?? null
}

export async function listStoredAttachmentNames(): Promise<string[]> {
  const db = await getMobileDb()
  return (await db.getAllKeys('attachments')).map(String)
}

export async function exportSyncBundleSince(sinceMs: number): Promise<SyncBundle> {
  const db = await getMobileDb()
  const [tasks, notes, anime, tombstones, settings] = await Promise.all([
    db.getAll('tasks'),
    db.getAll('notes'),
    db.getAll('anime'),
    db.getAll('tombstones'),
    db.getAll('settings')
  ])
  const allowedSettings: SyncSettingEntry[] = []
  for (const s of settings) {
    if (isSyncAllowedSettingKey(s.key) && s.updatedAt > sinceMs) {
      allowedSettings.push({ key: s.key, value: s.value, updatedAt: s.updatedAt })
    }
  }
  return {
    tasks: tasks.filter((t) => t.updatedAt > sinceMs),
    notes: notes.filter((n) => n.updatedAt > sinceMs),
    anime: anime.filter((a) => a.updatedAt > sinceMs),
    tombstones: tombstones.filter((t) => t.deletedAt > sinceMs),
    settings: allowedSettings
  }
}

export async function applyRemoteSyncBundle(bundle: SyncBundle): Promise<{
  changed: boolean
  referencedAttachments: string[]
}> {
  const db = await getMobileDb()
  const localTombs = await db.getAll('tombstones')
  const tombMap = buildTombstoneMap([...localTombs, ...(bundle.tombstones ?? [])])
  let changed = false

  const tx = db.transaction(['tasks', 'notes', 'anime', 'tombstones', 'settings'], 'readwrite')

  for (const tomb of bundle.tombstones ?? []) {
    if (!tomb?.entityId) continue
    const key = `${tomb.entityType}:${tomb.entityId}`
    const prev = await tx.objectStore('tombstones').get(key)
    if (!prev || tomb.deletedAt > prev.deletedAt) {
      await tx.objectStore('tombstones').put(tomb, key)
    }
    const storeName: 'tasks' | 'notes' | 'anime' =
      tomb.entityType === 'task' ? 'tasks' : tomb.entityType === 'note' ? 'notes' : 'anime'
    const existing = await tx.objectStore(storeName).get(tomb.entityId)
    if (existing && existing.updatedAt <= tomb.deletedAt) {
      await tx.objectStore(storeName).delete(tomb.entityId)
      changed = true
    }
  }

  for (const task of bundle.tasks ?? []) {
    const tombAt = tombMap.get(`task:${task.id}`)
    if (tombAt !== undefined && tombAt >= task.updatedAt) continue
    const existing = await tx.objectStore('tasks').get(task.id)
    if (existing) {
      if (existing.updatedAt > task.updatedAt) continue
      if (
        existing.updatedAt === task.updatedAt &&
        !(existing.status === 'open' && task.status !== 'open')
      ) {
        continue
      }
    }
    await tx.objectStore('tasks').put(task)
    changed = true
  }

  if (changed) {
    const openRepeats = (await tx.objectStore('tasks').getAll()).filter(
      (t) => t.status === 'open' && t.repeatRule !== 'none'
    )
    const deduped = dedupeRepeatOpenTasks(openRepeats, Date.now())
    if (deduped.dismissedIds.length > 0) {
      const dismissedSet = new Set(deduped.dismissedIds)
      for (const t of deduped.tasks) {
        if (dismissedSet.has(t.id)) {
          await tx.objectStore('tasks').put(t)
        }
      }
    }
  }

  for (const note of bundle.notes ?? []) {
    const tombAt = tombMap.get(`note:${note.id}`)
    if (tombAt !== undefined && tombAt >= note.updatedAt) continue
    const existing = await tx.objectStore('notes').get(note.id)
    if (existing && existing.updatedAt >= note.updatedAt) continue
    await tx.objectStore('notes').put(note)
    changed = true
  }

  for (const item of bundle.anime ?? []) {
    const tombAt = tombMap.get(`anime:${item.id}`)
    if (tombAt !== undefined && tombAt >= item.updatedAt) continue
    const existing = await tx.objectStore('anime').get(item.id)
    if (existing && existing.updatedAt >= item.updatedAt) continue
    if (typeof item.bgmSubjectId === 'number' && Number.isFinite(item.bgmSubjectId) && item.bgmSubjectId > 0) {
      const allAnime = await tx.objectStore('anime').getAll()
      let skipIncoming = false
      for (const other of allAnime) {
        if (other.id === item.id || other.bgmSubjectId !== item.bgmSubjectId) continue
        if (other.updatedAt > item.updatedAt || (other.updatedAt === item.updatedAt && other.watchedEp > item.watchedEp)) {
          skipIncoming = true
          break
        }
        await tx.objectStore('anime').delete(other.id)
        await tx.objectStore('tombstones').put(
          {
            entityType: 'anime',
            entityId: other.id,
            deletedAt: Math.max(Date.now(), item.updatedAt)
          },
          `anime:${other.id}`
        )
      }
      if (skipIncoming) continue
    }
    await tx.objectStore('tombstones').delete(`anime:${item.id}`)
    await tx.objectStore('anime').put(item)
    changed = true
  }

  for (const entry of bundle.settings ?? []) {
    if (!isSyncAllowedSettingKey(entry.key)) continue
    const existing = await tx.objectStore('settings').get(entry.key)
    if (existing && existing.updatedAt >= entry.updatedAt) continue
    await tx.objectStore('settings').put({
      key: entry.key,
      value: entry.value,
      updatedAt: entry.updatedAt
    })
    changed = true
  }

  await tx.done

  const allTasks = await db.getAll('tasks')
  const allNotes = await db.getAll('notes')
  return {
    changed,
    referencedAttachments: collectReferencedAttachments(allTasks, allNotes)
  }
}

export async function recordLocalTombstone(entityType: SyncEntityType, entityId: string): Promise<void> {
  const db = await getMobileDb()
  await db.put(
    'tombstones',
    { entityType, entityId, deletedAt: Date.now() },
    `${entityType}:${entityId}`
  )
}
