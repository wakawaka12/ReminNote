import { useCallback, useEffect, useRef, useState } from 'react'
import { App as CapApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { StatusBar, Style } from '@capacitor/status-bar'
import { Calendar, Plus, Settings, Sparkles, Tv, X } from 'lucide-react'
import { shouldAutoMoveAiringToBacklog } from '@shared/anime'
import { getWorkDate, parseDayBoundaryHour } from '@shared/date'
import { extractFirstUrl, parseCaptureInput } from '@shared/nlp'
import type {
  AllDayReminderInterval,
  AnimeCollectionStatus,
  AnimeItem,
  BangumiCandidate,
  NoteItem,
  TaskItem,
  UpdateTaskInput
} from '@shared/types'
import { AnimeTab } from './components/AnimeTab'
import { QuickCaptureSheet, type CaptureSubmitPayload } from './components/QuickCaptureSheet'
import { ScheduleTab } from './components/ScheduleTab'
import { SettingsTab } from './components/SettingsTab'
import { SparksTab } from './components/SparksTab'
import { TaskEditSheet } from './components/TaskEditSheet'
import { buildUpcomingAlarms, buildWidgetSnapshot } from './lib/alarmPlanner'
import { fetchMobileBangumiCalendar } from './lib/bangumi'
import { dispatchBackAction, useBackHandler } from './lib/backHandler'
import {
  completeTaskSilently,
  createNote,
  createTask,
  deferAllOverdueToDate,
  deferTaskToDate,
  deleteAnime,
  deleteTask,
  ensureRollingRepeatTasks,
  getAllSettingsMap,
  listAllAnime,
  listAllNotes,
  listAllTasks,
  patchAnime,
  restoreTask,
  setSetting,
  toggleTask,
  updateNoteStatus,
  updateTask,
  upsertAnime,
  upsertAnimeBatch
} from './lib/db'
import {
  ackPendingNativeActions,
  consumeOpenCaptureFlag,
  consumeOpenTab,
  consumePendingShare,
  getPermissionHealth,
  isAndroidNative,
  peekPendingNativeActions,
  syncNativeState,
  type PendingSharePayload
} from './lib/nativeBridge'
import { ensureMobileDeviceId, runMobileCloudSync } from './lib/sync'

type TabId = 'schedule' | 'sparks' | 'anime' | 'settings'
type ThemePref = 'system' | 'light' | 'dark'

export function App() {
  const [tab, setTab] = useState<TabId>('schedule')
  const [settingsInitialSubPage, setSettingsInitialSubPage] = useState<
    null | 'sync' | 'permissions' | 'schedule' | 'bangumi'
  >(null)
  const [missingPermCount, setMissingPermCount] = useState(0)
  const [permBannerDismissed, setPermBannerDismissed] = useState(false)
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [notes, setNotes] = useState<NoteItem[]>([])
  const [anime, setAnime] = useState<AnimeItem[]>([])
  const [selectedDate, setSelectedDate] = useState(() => getWorkDate(new Date(), 4))
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [captureOpen, setCaptureOpen] = useState(false)
  const [pendingShare, setPendingShare] = useState<PendingSharePayload | null>(null)
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null)
  const [previewImg, setPreviewImg] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [undoTask, setUndoTask] = useState<TaskItem | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null)
  const [lastSyncError, setLastSyncError] = useState<string | null>(null)
  const [themePref, setThemePref] = useState<ThemePref>(
    () => (localStorage.getItem('rn_theme') as ThemePref) || 'system'
  )

  const syncTimerRef = useRef<number | null>(null)
  const syncMutexRef = useRef<Promise<void> | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const didInitDateRef = useRef(false)
  const lastBackAtRef = useRef(0)

  const dayBoundaryHour = parseDayBoundaryHour(settings['dayBoundaryHour'], 4)
  const todayWorkDate = getWorkDate(new Date(nowTick), dayBoundaryHour)
  const prevTodayRef = useRef(todayWorkDate)
  const syncEnabled = settings['cloudSyncEnabled'] === '1'

  useEffect(() => {
    if (didInitDateRef.current || settings['dayBoundaryHour'] === undefined) return
    didInitDateRef.current = true
    const initToday = getWorkDate(new Date(), parseDayBoundaryHour(settings['dayBoundaryHour'], 4))
    prevTodayRef.current = initToday
    setSelectedDate(initToday)
  }, [settings])

  useEffect(() => {
    const prev = prevTodayRef.current
    if (prev !== todayWorkDate) {
      prevTodayRef.current = todayWorkDate
      setSelectedDate((cur) => (cur === prev ? todayWorkDate : cur))
    }
  }, [todayWorkDate])

  const showToast = useCallback((msg: string, undoTarget?: TaskItem) => {
    setToast(msg)
    setUndoTask(undoTarget ?? null)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      setUndoTask(null)
    }, undoTarget ? 5000 : 2600)
  }, [])

  // 注册顶层弹层与 Tab 返回栈（优先级：大图预览 100 > 选择器 90 > 弹层 70 > 设置子页 50 > Tab 回退 20）
  useBackHandler(Boolean(previewImg), () => setPreviewImg(null), 100)
  useBackHandler(
    captureOpen,
    () => {
      setCaptureOpen(false)
      setPendingShare(null)
    },
    70
  )
  useBackHandler(Boolean(editingTask), () => setEditingTask(null), 70)
  useBackHandler(tab !== 'schedule', () => setTab('schedule'), 20)

  useEffect(() => {
    const backListenerPromise = CapApp.addListener('backButton', () => {
      if (dispatchBackAction()) return
      const now = Date.now()
      if (now - lastBackAtRef.current < 1800) {
        void CapApp.minimizeApp().catch(() => undefined)
      } else {
        lastBackAtRef.current = now
        showToast('再滑一次返回桌面')
      }
    })
    return () => {
      void backListenerPromise.then((h) => h.remove()).catch(() => undefined)
    }
  }, [showToast])

  // 主题应用与状态栏色调联动
  useEffect(() => {
    localStorage.setItem('rn_theme', themePref)
    const apply = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const isDark = themePref === 'dark' || (themePref === 'system' && prefersDark)
      document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
      if (isAndroidNative()) {
        void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => undefined)
      }
    }
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [themePref])

  const pushToNative = useCallback(
    async (
      curTasks: TaskItem[],
      curAnime: AnimeItem[],
      curSettings: Record<string, string>
    ) => {
      const bh = parseDayBoundaryHour(curSettings['dayBoundaryHour'], 4)
      const now = new Date()
      const alarms = buildUpcomingAlarms({
        tasks: curTasks,
        anime: curAnime,
        now,
        dayBoundaryHour: bh,
        quietEnabled: curSettings['quietEnabled'] === '1',
        quietStart: curSettings['quietStart'] || '23:30',
        quietEnd: curSettings['quietEnd'] || '08:00',
        allDayIntervalHours: (Number(curSettings['allDayReminderIntervalHours'] ?? 3) ||
          0) as AllDayReminderInterval,
        allDayEvePreviewEnabled: curSettings['allDayEvePreviewEnabled'] !== '0',
        mutedWorkDate: curSettings['allDayMutedWorkDate'] || null
      })
      const widget = buildWidgetSnapshot(curTasks, now, bh, curAnime)
      const deviceId = await ensureMobileDeviceId()
      const mode: 'webdav' | 'server' =
        curSettings['cloudSyncMode'] === 'server' || curSettings['cloudSyncMode'] === 'webdav'
          ? curSettings['cloudSyncMode']
          : curSettings['cloudSyncToken'] && !curSettings['cloudSyncWebdavUrl']
            ? 'server'
            : 'webdav'
      await syncNativeState(alarms, widget, {
        enabled: curSettings['cloudSyncEnabled'] === '1',
        mode,
        serverUrl: curSettings['cloudSyncUrl'] || '',
        token: curSettings['cloudSyncToken'] || '',
        deviceId
      })
    },
    []
  )

  const reloadAll = useCallback(async () => {
    const [s, t, n, a] = await Promise.all([
      getAllSettingsMap(),
      listAllTasks(),
      listAllNotes(),
      listAllAnime()
    ])
    setSettings(s)
    setTasks(t)
    setNotes(n)
    setAnime(a)
    const last = Number(s['cloudSyncLastPushAt'] || 0)
    if (last > 0) setLastSyncAt(last)
    setLastSyncError(s['cloudSyncLastError'] || null)
    await pushToNative(t, a, s)
    if (isAndroidNative()) {
      const health = await getPermissionHealth()
      const needsExact = health.sdkInt >= 31
      const missing = [
        !health.notificationsGranted,
        needsExact && !health.exactAlarmGranted,
        !health.batteryOptimizationIgnored
      ].filter(Boolean).length
      setMissingPermCount(missing)
    }
  }, [pushToNative])

  const drainAndApplyPendingActions = useCallback(async () => {
    const actions = await peekPendingNativeActions()
    if (actions.length === 0) return false
    for (const act of actions) {
      if (act.action === 'complete_task' && act.taskId) {
        await completeTaskSilently(act.taskId)
      } else if (act.action === 'mute_allday' && act.workDate) {
        await setSetting('allDayMutedWorkDate', act.workDate)
      }
    }
    await ackPendingNativeActions(actions.length)
    return true
  }, [])

  const triggerSyncNow = useCallback(async () => {
    if (syncMutexRef.current) return syncMutexRef.current
    const job = (async () => {
      setSyncing(true)
      try {
        await drainAndApplyPendingActions()
        const res = await runMobileCloudSync()
        setLastSyncError(res.ok ? null : res.error)
        if (res.ok && res.serverTime) setLastSyncAt(res.serverTime)
        if (res.ok && res.changed) {
          const s = await getAllSettingsMap()
          const bh = parseDayBoundaryHour(s['dayBoundaryHour'], 4)
          await ensureRollingRepeatTasks(getWorkDate(new Date(), bh))
        }
        await reloadAll()
      } finally {
        setSyncing(false)
      }
    })().finally(() => {
      syncMutexRef.current = null
    })
    syncMutexRef.current = job
    return job
  }, [drainAndApplyPendingActions, reloadAll])

  const scheduleSync = useCallback(
    (delayMs = 1500) => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current)
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null
        void triggerSyncNow()
      }, delayMs)
    },
    [triggerSyncNow]
  )

  const ensureMobileRollingRepeats = useCallback(
    async (syncAfter = true) => {
      const s = await getAllSettingsMap()
      const bh = parseDayBoundaryHour(s['dayBoundaryHour'], 4)
      const spawned = await ensureRollingRepeatTasks(getWorkDate(new Date(), bh))
      if (spawned.length > 0) {
        await reloadAll()
        if (syncAfter) scheduleSync()
        return true
      }
      return false
    },
    [reloadAll, scheduleSync]
  )

  const checkIncomingIntents = useCallback(async () => {
    const share = await consumePendingShare()
    if (share) {
      setPendingShare(share)
      setCaptureOpen(true)
      return
    }
    const openCap = await consumeOpenCaptureFlag()
    if (openCap) {
      setPendingShare(null)
      setCaptureOpen(true)
      return
    }
    const targetTab = await consumeOpenTab()
    if (targetTab === 'anime' || targetTab === 'schedule' || targetTab === 'sparks' || targetTab === 'settings') {
      setTab(targetTab)
    }
  }, [])

  // 启动加载与监听原生前后台/分享事件
  useEffect(() => {
    void (async () => {
      await reloadAll()
      const hadActions = await drainAndApplyPendingActions()
      if (hadActions) {
        await reloadAll()
      }
      await ensureMobileRollingRepeats(true)
      await checkIncomingIntents()
      void triggerSyncNow()
      void (async () => {
        try {
          const all = await listAllAnime()
          const airing = all.filter((a) => a.mode === 'airing')
          if (airing.length === 0) return
          let inCalendarIds = new Set<number>()
          if (airing.some((a) => a.airDate)) {
            try {
              const cal = await fetchMobileBangumiCalendar()
              inCalendarIds = new Set(cal.map((c) => c.subjectId))
            } catch {
              // 离线时不按天数降级，仅按总集数判定
            }
          }
          const allowAgeFallback = inCalendarIds.size > 0
          let changed = false
          for (const a of airing) {
            if (shouldAutoMoveAiringToBacklog(a, { inCalendarIds, allowAgeFallback })) {
              await patchAnime(a.id, { mode: 'backlog' })
              changed = true
            }
          }
          if (changed) {
            await reloadAll()
            scheduleSync()
          }
        } catch {
          // 静默忽略
        }
      })()
    })()

    const handleShareEvent = () => {
      void checkIncomingIntents()
    }
    window.addEventListener('rn:native-intent', handleShareEvent)

    const listenerPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        setNowTick(Date.now())
        void ensureMobileRollingRepeats(true)
        void checkIncomingIntents()
        void triggerSyncNow()
      }
    })

    const clockTick = window.setInterval(() => {
      setNowTick(Date.now())
    }, 60_000)

    const poll = window.setInterval(() => {
      void triggerSyncNow()
    }, 3 * 60_000)

    return () => {
      window.removeEventListener('rn:native-intent', handleShareEvent)
      void listenerPromise.then((h) => h.remove()).catch(() => undefined)
      window.clearInterval(clockTick)
      window.clearInterval(poll)
    }
  }, [checkIncomingIntents, ensureMobileRollingRepeats, reloadAll, triggerSyncNow])

  const hapticLight = () => {
    if (isAndroidNative()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined)
    }
  }

  const handleCaptureSubmit = async (payload: CaptureSubmitPayload) => {
    if (payload.mode === 'task') {
      const parsed = parseCaptureInput(
        payload.rawText,
        new Date(),
        dayBoundaryHour,
        payload.baseWorkDate
      )
      await createTask({
        title: parsed.title,
        kind: parsed.kind,
        workDate: parsed.workDate,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        repeatRule: parsed.repeatRule,
        urgent: payload.urgent || parsed.urgent,
        imagePath: payload.imagePath
      })
      if (parsed.repeatRule !== 'none') {
        await ensureRollingRepeatTasks(todayWorkDate)
      }
      setSelectedDate(parsed.workDate)
      setTab('schedule')
      showToast('已添加计划')
    } else {
      const url = extractFirstUrl(payload.rawText)
      await createNote({
        content: payload.rawText,
        url,
        imagePath: payload.imagePath
      })
      setTab('sparks')
      showToast('已存入灵感箱')
    }
    hapticLight()
    setPendingShare(null)
    await reloadAll()
    scheduleSync()
  }

  const handleToggleTask = async (id: string) => {
    const res = await toggleTask(id)
    if (res) {
      if (res.task.repeatRule !== 'none' && res.task.status === 'done') {
        await ensureRollingRepeatTasks(todayWorkDate)
      }
      hapticLight()
      showToast(
        res.task.status === 'done'
          ? res.spawnedTask
            ? '已完成，已生成下一期重复计划'
            : '已完成'
          : '已恢复为未完成'
      )
      await reloadAll()
      scheduleSync()
    }
  }

  const handleSaveTask = async (input: UpdateTaskInput) => {
    await updateTask(input)
    if (input.repeatRule && input.repeatRule !== 'none') {
      await ensureRollingRepeatTasks(todayWorkDate)
    }
    await reloadAll()
    scheduleSync()
    showToast('已保存修改')
  }

  const handleDeleteTask = async (id: string) => {
    const prev = tasks.find((t) => t.id === id)
    await deleteTask(id)
    await reloadAll()
    scheduleSync()
    showToast('已删除', prev)
  }

  const handlePromoteNote = async (note: NoteItem) => {
    const parsed = parseCaptureInput(note.content, new Date(), dayBoundaryHour, todayWorkDate)
    const created = await createTask({
      title: parsed.title,
      kind: parsed.kind,
      workDate: parsed.workDate,
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      repeatRule: parsed.repeatRule,
      urgent: parsed.urgent,
      imagePath: note.imagePath,
      sourceNoteId: note.id
    })
    await updateNoteStatus(note.id, 'promoted', { promotedTaskId: created.id })
    await reloadAll()
    scheduleSync()
    setSelectedDate(parsed.workDate)
    setTab('schedule')
    showToast('已转为日程')
  }

  const handleOpenUrl = async (url: string) => {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) return
    try {
      await Browser.open({ url: trimmed })
    } catch {
      window.open(trimmed, '_blank', 'noopener,noreferrer')
    }
  }

  const handleSubscribe = async (c: BangumiCandidate) => {
    await upsertAnime({
      id: `bgm-${c.subjectId}`,
      bgmSubjectId: c.subjectId,
      title: c.title,
      posterKey: 'frieren',
      posterUrl: c.posterUrl,
      mode: c.mode || 'airing',
      collectionStatus: 'watching',
      airDate: c.airDate,
      weekday: c.weekday,
      airTime: c.airTime || '23:00',
      subOffsetMin: 60,
      currentEp: 1,
      watchedEp: 0,
      totalEp: c.totalEp || 12,
      score: c.score ?? null,
      rank: c.rank ?? null,
      userRate: null,
      pinned: false,
      updatedAt: Date.now()
    })
    await reloadAll()
    scheduleSync()
    showToast(`已订阅《${c.title}》`)
  }

  const bangumiSyncTypes = (settings['bangumiSyncTypes'] || 'watching,wish,on_hold,completed')
    .split(',')
    .filter(Boolean) as AnimeCollectionStatus[]

  return (
    <div className="h-full flex flex-col" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <main className="flex-1 overflow-y-auto safe-top">
        {missingPermCount > 0 && !permBannerDismissed && tab !== 'settings' && (
          <div className="px-4 pt-2 max-w-lg mx-auto">
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold"
              style={{ background: 'var(--urgent-soft)', color: 'var(--urgent)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSubPage('permissions')
                  setTab('settings')
                }}
                className="flex-1 text-left truncate"
              >
                提醒权限待开启（{missingPermCount} 项）· 去设置 ›
              </button>
              <button
                type="button"
                onClick={() => setPermBannerDismissed(true)}
                className="shrink-0 p-0.5"
                aria-label="忽略"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
        {tab === 'schedule' && (
          <ScheduleTab
            todayWorkDate={todayWorkDate}
            selectedDate={selectedDate}
            dayBoundaryHour={dayBoundaryHour}
            tasks={tasks}
            anime={anime}
            onOpenAnimeTab={() => setTab('anime')}
            syncing={syncing}
            lastSyncAt={lastSyncAt}
            lastSyncError={lastSyncError}
            syncEnabled={syncEnabled}
            onSelectDate={setSelectedDate}
            onToggleTask={handleToggleTask}
            onEditTask={(t) => setEditingTask(t)}
            onDeferTask={async (id) => {
              await deferTaskToDate(id, todayWorkDate)
              await reloadAll()
              scheduleSync()
              showToast('已移至今天')
            }}
            onDeferAllOverdue={async () => {
              const n = await deferAllOverdueToDate(todayWorkDate)
              await reloadAll()
              scheduleSync()
              showToast(`已将 ${n} 项移至今天`)
            }}
            onSyncNow={triggerSyncNow}
            onPreviewImage={(url) => setPreviewImg(url)}
          />
        )}

        {tab === 'sparks' && (
          <SparksTab
            notes={notes}
            onPromoteToTask={handlePromoteNote}
            onArchiveNote={async (id) => {
              await updateNoteStatus(id, 'archived')
              await reloadAll()
              scheduleSync()
              showToast('已归档')
            }}
            onRestoreNote={async (id) => {
              await updateNoteStatus(id, 'active')
              await reloadAll()
              scheduleSync()
              showToast('已恢复')
            }}
            onDismissNote={async (id) => {
              const prev = notes.find((n) => n.id === id)
              await updateNoteStatus(id, 'dismissed')
              await reloadAll()
              scheduleSync()
              showToast(prev?.status === 'archived' ? '已删除' : '已忽略')
            }}
            onOpenUrl={handleOpenUrl}
            onPreviewImage={(url) => setPreviewImg(url)}
          />
        )}

        {tab === 'anime' && (
          <AnimeTab
            animeList={anime}
            bangumiUsername={settings['bangumiUsername'] || ''}
            bangumiToken={settings['bangumiToken'] || ''}
            bangumiSyncTypes={bangumiSyncTypes}
            externalPlayer={settings['mobileExternalPlayer'] === 'web' ? 'web' : 'kazumi'}
            onUpsertBatch={async (items) => {
              await upsertAnimeBatch(items)
              await reloadAll()
              scheduleSync()
            }}
            onSubscribe={handleSubscribe}
            onWatchPlusOne={async (id) => {
              const cur = anime.find((a) => a.id === id)
              if (!cur) return
              await patchAnime(id, { watchedEp: Math.min(cur.totalEp || 9999, cur.watchedEp + 1) })
              hapticLight()
              await reloadAll()
              scheduleSync()
            }}
            onTogglePin={async (item) => {
              await patchAnime(item.id, { pinned: !item.pinned })
              await reloadAll()
              scheduleSync()
            }}
            onToggleMode={async (item) => {
              const nextMode = item.mode === 'airing' ? 'backlog' : 'airing'
              await patchAnime(item.id, { mode: nextMode })
              await reloadAll()
              scheduleSync()
              showToast(nextMode === 'backlog' ? '已转补番' : '已转连载')
            }}
            onUpdateAnime={async (id, patch) => {
              await patchAnime(id, patch)
              await reloadAll()
              scheduleSync()
            }}
            onOpenSettings={() => {
              setSettingsInitialSubPage('bangumi')
              setTab('settings')
            }}
            onDeleteAnime={async (id) => {
              await deleteAnime(id)
              await reloadAll()
              scheduleSync()
              showToast('已移除订阅')
            }}
            onOpenUrl={handleOpenUrl}
            onToast={showToast}
          />
        )}

        {tab === 'settings' && (
          <SettingsTab
            settings={settings}
            syncing={syncing}
            lastSyncAt={lastSyncAt}
            lastSyncError={lastSyncError}
            themePref={themePref}
            initialSubPage={settingsInitialSubPage}
            onConsumeInitialSubPage={() => setSettingsInitialSubPage(null)}
            onUpdateSetting={async (k, v) => {
              await setSetting(k, v)
              await reloadAll()
              if (k !== 'cloudSyncEnabled') scheduleSync()
            }}
            onApplyPairing={async (payload) => {
              if (payload.mode === 'webdav') {
                await setSetting('cloudSyncMode', 'webdav')
                await setSetting('cloudSyncWebdavUrl', payload.webdavUrl)
                await setSetting('cloudSyncWebdavUsername', payload.webdavUsername)
                await setSetting('cloudSyncWebdavPassword', payload.webdavPassword)
              } else {
                await setSetting('cloudSyncMode', 'server')
                await setSetting('cloudSyncUrl', payload.serverUrl)
                await setSetting('cloudSyncToken', payload.token)
              }
              await setSetting('cloudSyncEnabled', '1')
              await reloadAll()
              await triggerSyncNow()
              showToast('云同步配置已生效')
            }}
            onSyncNow={triggerSyncNow}
            onThemeChange={setThemePref}
            onToast={showToast}
          />
        )}
      </main>

      {/* 浮动速记按钮 */}
      {tab !== 'settings' && (
        <button
          type="button"
          onClick={() => {
            setPendingShare(null)
            setCaptureOpen(true)
          }}
          className="fixed right-5 bottom-[calc(76px+max(env(safe-area-inset-bottom,0px),var(--rn-inset-bottom,0px)))] w-14 h-14 rounded-full flex items-center justify-center shadow-lg btn-press z-30"
          style={{
            background: tab === 'sparks' ? 'var(--spark)' : 'var(--accent)',
            color: tab === 'sparks' ? 'var(--on-spark)' : 'var(--on-accent)'
          }}
          aria-label="快速记录"
        >
          <Plus size={26} strokeWidth={2.5} />
        </button>
      )}

      {/* 底部 4 Tab 导航栏 */}
      <nav
        className="border-t backdrop-blur-md safe-bottom z-20"
        style={{ background: 'var(--nav-bg)', borderColor: 'var(--border)' }}
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 h-[60px]">
          {([
            ['schedule', '日程', Calendar],
            ['sparks', '灵感', Sparkles],
            ['anime', '追番', Tv],
            ['settings', '设置', Settings]
          ] as Array<[TabId, string, typeof Calendar]>).map(([id, label, Icon]) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold btn-press"
                style={{
                  color: active
                    ? id === 'sparks'
                      ? 'var(--spark)'
                      : id === 'anime'
                        ? 'var(--anime)'
                        : 'var(--accent)'
                    : 'var(--text-muted)'
                }}
              >
                <span className="relative">
                  <Icon size={20} strokeWidth={active ? 2.4 : 1.9} />
                  {id === 'anime' &&
                    anime.some(
                      (a) =>
                        a.collectionStatus === 'watching' &&
                        a.mode === 'airing' &&
                        a.watchedEp < a.currentEp
                    ) && (
                      <span
                        className="absolute -top-0.5 -right-1.5 w-2 h-2 rounded-full"
                        style={{ background: 'var(--urgent)' }}
                      />
                    )}
                </span>
                <span>{label}</span>
              </button>
            )
          })}
        </div>
      </nav>

      {/* 速记面板 */}
      <QuickCaptureSheet
        open={captureOpen}
        defaultMode={tab === 'sparks' ? 'spark' : 'task'}
        baseWorkDate={selectedDate}
        dayBoundaryHour={dayBoundaryHour}
        pendingShare={pendingShare}
        onClose={() => {
          setCaptureOpen(false)
          setPendingShare(null)
        }}
        onSubmit={handleCaptureSubmit}
        onPreviewImage={(url) => setPreviewImg(url)}
      />

      {/* 编辑计划面板 */}
      <TaskEditSheet
        task={editingTask}
        onClose={() => setEditingTask(null)}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        onPreviewImage={(url) => setPreviewImg(url)}
      />

      {/* 大图预览 */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImg(null)}
            className="absolute top-12 right-4 w-10 h-10 rounded-full bg-black/65 border border-white/25 text-white flex items-center justify-center"
            aria-label="关闭"
          >
            <X size={20} />
          </button>
          <img
            src={previewImg}
            alt="图片预览"
            className="max-w-full max-h-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* 轻提示 Toast */}
      {toast && (
        <div className="fixed top-[calc(14px+max(env(safe-area-inset-top,0px),var(--rn-inset-top,0px)))] left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full text-xs font-semibold text-white shadow-lg bg-neutral-900/90 whitespace-nowrap flex items-center gap-3">
          <span>{toast}</span>
          {undoTask && (
            <button
              type="button"
              onClick={async () => {
                const target = undoTask
                setToast(null)
                setUndoTask(null)
                await restoreTask(target)
                await reloadAll()
                scheduleSync()
              }}
              className="underline font-bold text-amber-300"
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  )
}
