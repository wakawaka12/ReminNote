import { join } from 'node:path'
import { inferAnimeMode, shouldAutoMoveAiringToBacklog } from '../shared/anime'
import { lookupAnimeScheduleSlot } from '../shared/bangumiSchedule'
import type { AnimeMode, BangumiCandidate } from '../shared/types'
import { fetchAiredEpisodeCount, fetchCalendar } from './bangumi'
import { getBangumiScheduleMap } from './bangumiData'
import type { ReminNoteDb } from './db'
import type { DataPaths } from './paths'

const CALENDAR_TTL_MS = 10 * 60 * 1000

export type AnimeScheduleServiceDeps = {
  getDb: () => ReminNoteDb | null
  getDataPaths: () => DataPaths | null
  getBangumiToken: () => string
  syncStateFromDb: () => void
  syncAndBroadcast: () => void
  scheduleCloudSync: () => void
}

export type AnimeScheduleService = {
  loadScheduleMap: () => Promise<Record<string, string>>
  enrichCandidatesWithSchedule: (
    list: BangumiCandidate[],
    schedMap: Record<string, string>
  ) => BangumiCandidate[]
  backfillDefaultAnimeSchedules: () => Promise<void>
  autoDemoteFinishedAiringAnime: () => Promise<void>
  getCalendarMap: (force?: boolean) => Promise<Map<number, BangumiCandidate>>
  getCachedCalendarList: () => BangumiCandidate[] | null
  refreshAiredEpisodesInBackground: (
    targets: { id: string; subjectId: number; currentEp: number; inCalendar?: boolean; airDate?: string }[]
  ) => Promise<void>
}

export function createAnimeScheduleService(deps: AnimeScheduleServiceDeps): AnimeScheduleService {
  let calendarCache: {
    fetchedAt: number
    list: BangumiCandidate[]
    map: Map<number, BangumiCandidate>
  } | null = null

  async function loadScheduleMap(): Promise<Record<string, string>> {
    const dataPaths = deps.getDataPaths()
    return getBangumiScheduleMap({
      cacheFilePath: dataPaths ? join(dataPaths.rootDir, 'bangumi-schedule-cache.json') : undefined
    })
  }

  function enrichCandidatesWithSchedule(
    list: BangumiCandidate[],
    schedMap: Record<string, string>
  ): BangumiCandidate[] {
    return list.map((c) => {
      const hit = lookupAnimeScheduleSlot(schedMap, c.subjectId)
      return hit ? { ...c, weekday: hit.weekday, airTime: hit.airTime } : c
    })
  }

  async function backfillDefaultAnimeSchedules(): Promise<void> {
    const db = deps.getDb()
    if (!db) return
    const targets = db
      .listAnime()
      .filter(
        (a) =>
          a.collectionStatus === 'watching' &&
          a.mode === 'airing' &&
          a.bgmSubjectId !== null &&
          a.airTime === '23:00'
      )
    if (targets.length === 0) return

    const schedMap = await loadScheduleMap()
    const currentDb = deps.getDb()
    if (!currentDb) return
    let updatedCount = 0
    for (const a of targets) {
      const hit = lookupAnimeScheduleSlot(schedMap, a.bgmSubjectId!)
      if (!hit) continue
      if (hit.airTime === a.airTime && hit.weekday === a.weekday) continue
      const updated = currentDb.updateAnimeSchedule(a.id, {
        weekday: hit.weekday,
        airTime: hit.airTime
      })
      if (updated) updatedCount += 1
    }
    if (updatedCount > 0) {
      deps.syncStateFromDb()
    }
  }

  async function getCalendarMap(force = false): Promise<Map<number, BangumiCandidate>> {
    if (!force && calendarCache && Date.now() - calendarCache.fetchedAt < CALENDAR_TTL_MS) {
      return calendarCache.map
    }
    try {
      const list = await fetchCalendar(deps.getBangumiToken())
      const enriched = list.map((c) => ({ ...c, mode: 'airing' as const }))
      const map = new Map(enriched.map((c) => [c.subjectId, c]))
      calendarCache = { fetchedAt: Date.now(), list: enriched, map }
      return map
    } catch {
      return calendarCache?.map ?? new Map()
    }
  }

  function getCachedCalendarList(): BangumiCandidate[] | null {
    if (!calendarCache || Date.now() - calendarCache.fetchedAt >= CALENDAR_TTL_MS) return null
    return calendarCache.list
  }

  async function autoDemoteFinishedAiringAnime(): Promise<void> {
    const db = deps.getDb()
    if (!db) return
    const airing = db.listAnime().filter((a) => a.mode === 'airing')
    if (airing.length === 0) return

    const calMap = await getCalendarMap(false)
    const currentDb = deps.getDb()
    if (!currentDb) return
    const inCalendarIds = new Set(calMap.keys())
    const allowAgeFallback = calMap.size > 0
    let updatedCount = 0

    for (const a of airing) {
      if (shouldAutoMoveAiringToBacklog(a, { inCalendarIds, allowAgeFallback })) {
        const updated = currentDb.updateAnimeSchedule(a.id, { mode: 'backlog' })
        if (updated) updatedCount += 1
      }
    }
    if (updatedCount > 0) {
      deps.syncAndBroadcast()
      deps.scheduleCloudSync()
    }
  }

  async function refreshAiredEpisodesInBackground(
    targets: { id: string; subjectId: number; currentEp: number; inCalendar?: boolean; airDate?: string }[]
  ): Promise<void> {
    if (!deps.getDb() || targets.length === 0) return
    const concurrency = Math.min(5, targets.length)
    let cursor = 0
    let updatedCount = 0

    const worker = async (): Promise<void> => {
      while (cursor < targets.length) {
        const idx = cursor++
        const target = targets[idx]
        try {
          const { airedCount } = await fetchAiredEpisodeCount(
            target.subjectId,
            deps.getBangumiToken(),
            undefined,
            6_000
          )
          const currentDb = deps.getDb()
          if (!currentDb || airedCount <= 0) continue
          const latest = currentDb.getAnimeById(target.id)
          if (!latest) continue
          const patch: { currentEp?: number; mode?: AnimeMode } = {}
          if (airedCount > latest.currentEp) patch.currentEp = airedCount
          if (!target.inCalendar && latest.mode === 'airing') {
            const inferred = inferAnimeMode({
              inCalendar: false,
              airDate: target.airDate,
              totalEp: latest.totalEp,
              airedCount
            })
            if (inferred === 'backlog') patch.mode = 'backlog'
          }
          if (patch.currentEp !== undefined || patch.mode !== undefined) {
            currentDb.updateAnimeSchedule(target.id, patch)
            updatedCount += 1
          }
        } catch {
          // 单条章节查询失败或超时静默跳过，不阻塞 UI
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    if (updatedCount > 0 && deps.getDb()) {
      deps.syncAndBroadcast()
    }
  }

  return {
    loadScheduleMap,
    enrichCandidatesWithSchedule,
    backfillDefaultAnimeSchedules,
    autoDemoteFinishedAiringAnime,
    getCalendarMap,
    getCachedCalendarList,
    refreshAiredEpisodesInBackground
  }
}
