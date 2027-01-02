import { ipcMain } from 'electron'
import { inferAnimeMode } from '../../shared/anime'
import { lookupAnimeScheduleSlot } from '../../shared/bangumiSchedule'
import type {
  AnimeCollectionStatus,
  AnimeMode,
  BangumiCandidate
} from '../../shared/types'
import {
  fetchCalendar,
  fetchUserCollections,
  searchSubjects,
  updateCollectionStatusOnBangumi,
  type BangumiCollectionEntry
} from '../bangumi'
import type { UpsertAnimeInput } from '../db'
import { encryptSecret } from '../secretStore'
import type { MainIpcContext } from './types'

export function registerAnimeIpc(ctx: MainIpcContext): void {
  const { state, animeSchedule } = ctx

  ipcMain.handle('anime:watch', (_e, id: string) => {
    ctx.performWatchAnime(id)
  })

  ipcMain.handle('bangumi:search', async (_e, keyword: string) => {
    try {
      const [results, schedMap] = await Promise.all([
        searchSubjects(keyword, ctx.getBangumiToken()),
        animeSchedule.loadScheduleMap()
      ])
      return animeSchedule.enrichCandidatesWithSchedule(results, schedMap)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      ctx.showToast(`Bangumi 搜索失败：${msg}（请检查代理或在设置→Bangumi 配置反代）`)
      return []
    }
  })

  ipcMain.handle('bangumi:calendar', async () => {
    try {
      const [map, schedMap] = await Promise.all([
        animeSchedule.getCalendarMap(false),
        animeSchedule.loadScheduleMap()
      ])
      const cachedList = animeSchedule.getCachedCalendarList()
      if (cachedList && cachedList.length > 0) {
        return animeSchedule.enrichCandidatesWithSchedule(cachedList, schedMap)
      }
      if (map.size > 0) {
        return animeSchedule.enrichCandidatesWithSchedule(Array.from(map.values()), schedMap)
      }
      const list = await fetchCalendar(ctx.getBangumiToken())
      return animeSchedule.enrichCandidatesWithSchedule(
        list.map((c) => ({ ...c, mode: 'airing' as const })),
        schedMap
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      ctx.showToast(`拉取本季新番失败：${msg}（请检查代理或在设置→Bangumi 配置反代）`)
      return []
    }
  })

  ipcMain.handle('anime:subscribe', async (_e, candidate: BangumiCandidate) => {
    const db = ctx.getDb()
    if (!db) return
    const calMap = await animeSchedule.getCalendarMap(false)
    const inCalendar = calMap.has(candidate.subjectId)
    const mode: AnimeMode =
      candidate.mode ??
      inferAnimeMode({
        inCalendar,
        airDate: candidate.airDate,
        totalEp: candidate.totalEp
      })
    const schedHit = lookupAnimeScheduleSlot(await animeSchedule.loadScheduleMap(), candidate.subjectId)
    const airTime = schedHit?.airTime ?? candidate.airTime
    // 先立刻落库并刷新 UI，仅对「在看连载新番」异步补全已播集数
    const item = db.upsertAnimeFromBangumi({
      bgmSubjectId: candidate.subjectId,
      title: candidate.title,
      posterUrl: candidate.posterUrl,
      mode,
      collectionStatus: 'watching',
      airDate: candidate.airDate,
      weekday: schedHit ? schedHit.weekday : candidate.weekday,
      airTime,
      updateScheduleIfDefault: Boolean(schedHit || candidate.airTime),
      totalEp: candidate.totalEp,
      currentEp: mode === 'backlog' ? candidate.totalEp : 1,
      score: candidate.score ?? null,
      rank: candidate.rank ?? null
    })
    ctx.syncStateFromDb()
    ctx.showToast(`已加入${mode === 'backlog' ? '老番补番' : '连载追更'}：《${item.title}》`)
    if (mode === 'airing') {
      void animeSchedule.refreshAiredEpisodesInBackground([
        {
          id: item.id,
          subjectId: candidate.subjectId,
          currentEp: item.currentEp,
          inCalendar,
          airDate: candidate.airDate
        }
      ])
    }
  })

  ipcMain.handle(
    'anime:update-schedule',
    (
      _e,
      payload: {
        id: string
        mode?: AnimeMode
        weekday?: number
        airTime?: string
        subOffsetMin?: number
        currentEp?: number
        pinned?: boolean
      }
    ) => {
      const db = ctx.getDb()
      if (!db) return
      const updated = db.updateAnimeSchedule(payload.id, payload)
      if (updated) {
        ctx.syncStateFromDb()
        if (typeof payload.pinned === 'boolean') {
          ctx.showToast(
            payload.pinned
              ? `《${updated.title}》已置顶到侧边与气泡`
              : `已取消《${updated.title}》置顶`
          )
        } else if (payload.mode === 'backlog') {
          ctx.showToast(`《${updated.title}》已移入老番补番`)
        } else if (payload.mode === 'airing') {
          ctx.showToast(`《${updated.title}》已设为连载新番`)
        } else {
          ctx.showToast(`已更新《${updated.title}》放送偏移`)
        }
      }
    }
  )

  ipcMain.handle('anime:set-status', (_e, id: string, status: AnimeCollectionStatus) => {
    const db = ctx.getDb()
    if (!db) return
    const updated = db.updateAnimeCollectionStatus(id, status)
    if (!updated) return
    ctx.syncStateFromDb()
    const statusLabel: Record<AnimeCollectionStatus, string> = {
      watching: '在看',
      wish: '想看',
      on_hold: '搁置',
      completed: '看过'
    }
    ctx.showToast(`《${updated.title}》已移入「${statusLabel[status]}」`)
    const token = ctx.getBangumiToken()
    if (updated.bgmSubjectId && token) {
      void updateCollectionStatusOnBangumi(updated.bgmSubjectId, status, token).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        ctx.showToast(`本地已更新，Bangumi 写回失败：${msg}`)
      })
    }
  })

  ipcMain.handle('anime:remove', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    const removed = db.deleteAnime(id)
    if (removed) {
      ctx.syncStateFromDb()
      ctx.showToast(`已取消订阅《${removed.title}》`, { kind: 'restore-anime', item: removed })
    }
  })

  ipcMain.handle(
    'bangumi:config',
    (
      e,
      payload: {
        username: string
        token?: string
        clearToken?: boolean
        syncTypes?: AnimeCollectionStatus[]
      }
    ) => {
      const mainWc = ctx.getWindows()?.main.webContents
      if (!mainWc || mainWc.isDestroyed() || e.sender !== mainWc) return
      const db = ctx.getDb()
      state.bangumiUsername = payload.username.trim()
      db?.setSetting('bangumiUsername', state.bangumiUsername)
      if (payload.clearToken) {
        ctx.setBangumiToken('')
        db?.setSetting('bangumiToken', '')
      } else if (typeof payload.token === 'string' && payload.token.trim()) {
        const nextToken = payload.token.trim()
        ctx.setBangumiToken(nextToken)
        db?.setSetting('bangumiToken', encryptSecret(nextToken))
      }
      if (Array.isArray(payload.syncTypes) && payload.syncTypes.length > 0) {
        state.bangumiSyncTypes = payload.syncTypes
        db?.setSetting('bangumiSyncTypes', payload.syncTypes.join(','))
      }
      state.hasBangumiToken = Boolean(ctx.getBangumiToken())
      ctx.broadcast()
      ctx.scheduleCloudSync()
      ctx.showToast('Bangumi 配置已保存')
    }
  )

  ipcMain.handle('bangumi:sync', async () => {
    const db = ctx.getDb()
    if (!db) return { synced: 0, message: '数据库未就绪' }
    if (state.bangumiSyncProgress?.active) {
      return { synced: 0, message: '正在同步中，请稍候' }
    }
    const STATUS_LABEL: Record<AnimeCollectionStatus, string> = {
      watching: '在看',
      wish: '想看',
      on_hold: '搁置',
      completed: '看过'
    }
    const selectedStatuses =
      state.bangumiSyncTypes.length > 0
        ? state.bangumiSyncTypes
        : (['watching', 'wish', 'on_hold', 'completed'] as AnimeCollectionStatus[])
    const totalCategories = selectedStatuses.length
    const progressTracker = new Map<AnimeCollectionStatus, { done: number; total: number }>()
    for (const s of selectedStatuses) progressTracker.set(s, { done: 0, total: 1 })
    const fetchedByStatus = new Map<AnimeCollectionStatus, number>()
    let lastPercent = 4

    const myRunId = ctx.nextSyncProgressRunId()
    const prevTimer = ctx.getSyncProgressClearTimer()
    if (prevTimer) {
      clearTimeout(prevTimer)
      ctx.setSyncProgressClearTimer(null)
    }
    state.bangumiSyncProgress = {
      active: true,
      stage: '正在拉取当季放送表…',
      current: 0,
      total: totalCategories,
      syncedItems: 0,
      percent: lastPercent
    }
    ctx.broadcast()

    const pushProgress = (stage: string, current: number, rawPercent: number): void => {
      const syncedItems = Array.from(fetchedByStatus.values()).reduce((sum, n) => sum + n, 0)
      lastPercent = Math.min(99, Math.max(lastPercent, Math.round(rawPercent)))
      state.bangumiSyncProgress = {
        active: true,
        stage,
        current,
        total: totalCategories,
        syncedItems,
        percent: lastPercent
      }
      ctx.broadcast()
    }

    const scheduleClearProgress = (delayMs: number): void => {
      const old = ctx.getSyncProgressClearTimer()
      if (old) clearTimeout(old)
      const next = setTimeout(() => {
        if (ctx.getSyncProgressRunId() === myRunId) {
          state.bangumiSyncProgress = null
          ctx.broadcast()
        }
      }, delayMs)
      ctx.setSyncProgressClearTimer(next)
    }

    try {
      const [calMap, schedMap] = await Promise.all([
        animeSchedule.getCalendarMap(),
        animeSchedule.loadScheduleMap()
      ])
      pushProgress('正在连接 Bangumi 收藏接口…', 0, 8)

      let airingCount = 0
      let backlogCount = 0
      let wishCount = 0
      let onHoldCount = 0
      let completedCount = 0
      const bgTargets: {
        id: string
        subjectId: number
        currentEp: number
        inCalendar: boolean
        airDate: string
      }[] = []

      const persistCategory = (
        _status: AnimeCollectionStatus,
        entries: BangumiCollectionEntry[]
      ): void => {
        const curDb = ctx.getDb()
        if (!curDb || entries.length === 0) return
        const batchInputs: UpsertAnimeInput[] = []
        const metaList: {
          subjectId: number
          inCalendar: boolean
          airDate: string
          needsEpRefresh: boolean
        }[] = []

        for (const entry of entries) {
          const calHit = calMap.get(entry.subjectId)
          const inCalendar = Boolean(calHit)
          const mode = inferAnimeMode({
            inCalendar,
            airDate: entry.airDate,
            totalEp: entry.totalEp
          })
          if (entry.collectionStatus === 'watching') {
            if (mode === 'backlog') backlogCount += 1
            else airingCount += 1
          } else if (entry.collectionStatus === 'wish') {
            wishCount += 1
          } else if (entry.collectionStatus === 'on_hold') {
            onHoldCount += 1
          } else {
            completedCount += 1
          }

          const schedHit = lookupAnimeScheduleSlot(schedMap, entry.subjectId)
          batchInputs.push({
            bgmSubjectId: entry.subjectId,
            title: entry.title,
            posterUrl: entry.posterUrl,
            mode,
            updateMode: true,
            collectionStatus: entry.collectionStatus,
            updateStatus: true,
            airDate: entry.airDate,
            weekday: schedHit ? schedHit.weekday : calHit ? calHit.weekday : entry.weekday,
            airTime: schedHit?.airTime,
            updateScheduleIfDefault: Boolean(schedHit),
            totalEp: entry.totalEp,
            watchedEp: entry.epStatus,
            score: entry.score,
            rank: entry.rank,
            userRate: entry.userRate,
            currentEp:
              entry.collectionStatus === 'completed' || mode === 'backlog'
                ? Math.max(entry.totalEp, entry.epStatus, 1)
                : Math.max(entry.epStatus, 1)
          })
          metaList.push({
            subjectId: entry.subjectId,
            inCalendar,
            airDate: entry.airDate,
            needsEpRefresh: entry.collectionStatus === 'watching' && mode === 'airing'
          })
        }

        const saved = curDb.upsertAnimeBatch(batchInputs)
        for (let i = 0; i < saved.length; i++) {
          if (metaList[i].needsEpRefresh) {
            bgTargets.push({
              id: saved[i].id,
              subjectId: metaList[i].subjectId,
              currentEp: saved[i].currentEp,
              inCalendar: metaList[i].inCalendar,
              airDate: metaList[i].airDate
            })
          }
        }
        ctx.syncStateFromDb()
      }

      const { resolvedUsername, items, failedStatuses } = await fetchUserCollections(
        state.bangumiUsername,
        selectedStatuses,
        ctx.getBangumiToken(),
        persistCategory,
        ({ status, pageDone, pageTotal, fetchedCount }) => {
          progressTracker.set(status, { done: pageDone, total: Math.max(1, pageTotal) })
          if (fetchedCount > 0) fetchedByStatus.set(status, fetchedCount)
          let fracSum = 0
          let doneCats = 0
          for (const st of progressTracker.values()) {
            const frac = Math.min(1, st.done / st.total)
            fracSum += frac
            if (frac >= 1) doneCats += 1
          }
          const stage =
            pageDone === 0
              ? `正在读取「${STATUS_LABEL[status]}」…`
              : `正在同步「${STATUS_LABEL[status]}」第 ${pageDone}/${pageTotal} 页`
          pushProgress(stage, doneCats, 8 + 90 * (fracSum / totalCategories))
        }
      )
      if (resolvedUsername && resolvedUsername !== state.bangumiUsername) {
        state.bangumiUsername = resolvedUsername
        db.setSetting('bangumiUsername', resolvedUsername)
      }

      const summaryParts: string[] = []
      if (airingCount > 0) summaryParts.push(`连载 ${airingCount}`)
      if (backlogCount > 0) summaryParts.push(`补番 ${backlogCount}`)
      if (wishCount > 0) summaryParts.push(`想看 ${wishCount}`)
      if (onHoldCount > 0) summaryParts.push(`搁置 ${onHoldCount}`)
      if (completedCount > 0) summaryParts.push(`看过 ${completedCount}`)

      let message =
        summaryParts.length > 0
          ? `同步完成：${summaryParts.join(' / ')}`
          : `已同步 ${items.length} 部收藏`
      if (failedStatuses.length > 0) {
        const failedNames = failedStatuses.map((f) => STATUS_LABEL[f.status]).join('、')
        message =
          items.length > 0
            ? `已保存 ${items.length} 部（${summaryParts.join(' / ')}）；${failedNames}超时未拉完`
            : `Bangumi 同步超时：${failedNames}请求失败，请检查网络或代理`
      }
      state.bangumiSyncProgress = {
        active: false,
        stage: message,
        current: totalCategories,
        total: totalCategories,
        syncedItems: items.length,
        percent: 100
      }
      ctx.showToast(message)
      scheduleClearProgress(4_000)
      if (bgTargets.length > 0) {
        void animeSchedule.refreshAiredEpisodesInBackground(bgTargets)
      }
      ctx.warmupWatchingPosters()
      return { synced: items.length, message }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      state.bangumiSyncProgress = {
        active: false,
        stage: `同步失败：${message}`,
        current: 0,
        total: totalCategories,
        syncedItems: 0,
        percent: lastPercent
      }
      ctx.showToast(`Bangumi 同步失败：${message}（请检查代理或在设置→Bangumi 配置反代）`)
      scheduleClearProgress(4_000)
      return { synced: 0, message }
    }
  })
}
