import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  Notification,
  powerMonitor,
  protocol,
  screen,
  shell,
  Tray
} from 'electron'
import { evaluateQuotaAlerts, findDueResetBuckets } from '../shared/agyQuota'
import {
  computeSubReadySlot,
  inferAnimeMode,
  selectActiveBacklogAnime,
  selectTodayAiringAnime,
  shouldAutoMoveAiringToBacklog
} from '../shared/anime'
import { BUBBLE_ORB_PAD, BUBBLE_WIN_SIZE } from '../shared/bubble'
import { formatShortWorkDate, getWorkDate, parseDayBoundaryHour } from '../shared/date'
import { parseCaptureInput } from '../shared/nlp'
import {
  DEFAULT_PET_HIT_BOX,
  PET_HOVER_OPEN_DELAY_MS,
  PET_PAD,
  PET_PATROL_STEP_PX,
  PET_PATROL_TICK_MS,
  getPetWinSize,
  isPointInBubbleOrb,
  isPointInPetHitBox,
  pickDialogueLine,
  stepPetPatrol,
  transferWidgetPosition
} from '../shared/pet'
import { classifyForegroundContext } from '../shared/petContext'
import { getNextWorkDayStartTimestamp, isWithinQuietHours } from '../shared/scheduler'
import type {
  AlertItem,
  AllDayReminderInterval,
  AnimeCollectionStatus,
  AnimeMode,
  AppState,
  BangumiCandidate,
  CaptureImageDraft,
  GlassMaterial,
  PetContextScene,
  PetDialogueBucket,
  PetFxEvent,
  PetPopupMode,
  PetPose,
  PetScale,
  SkinId,
  UndoAction,
  UpdateTaskInput,
  WidgetMode
} from '../shared/types'
import {
  detectAgyCliPath,
  fetchAgyUsage,
  isAgyCliAvailable,
  isAntigravityRunning,
  loadAgyQuotaCache,
  saveAgyQuotaCache
} from './agyQuota'
import { getBackupInfo, runDailyBackup } from './backup'
import {
  fetchAiredEpisodeCount,
  fetchCalendar,
  fetchUserCollections,
  markEpisodeWatchedOnBangumi,
  resolveBangumiWebUrl,
  searchSubjects,
  setBangumiFetcher,
  updateCollectionStatusOnBangumi,
  type BangumiCollectionEntry
} from './bangumi'
import {
  getBangumiScheduleMap,
  lookupAnimeScheduleSlot,
  setBangumiDataFetcher
} from './bangumiData'
import { ReminNoteCloudSync } from './cloudSync'
import { ReminNoteDb, type UpsertAnimeInput } from './db'
import { ReminNoteLocalBridge, type LocalBridgeBinary } from './localBridge'
import {
  configurePublicEndpoints,
  getPublicEndpoints,
  normalizeHttpBaseUrl,
  resetPublicEndpoints,
  type PublicEndpointsConfig
} from '../shared/endpoints'
import {
  encodeSyncPairingCode,
  encodeWebDavPairingCode,
  normalizeSyncServerUrl
} from '../shared/sync'
import { appendErrorLog } from './errorLog'
import { queryFullscreenState } from './fullscreen'
import {
  buildKazumiDeepLink,
  detectKazumiPath,
  isKazumiPathAvailable,
  launchKazumiExecutable
} from './kazumi'
import { resolveDataPaths, type DataPaths } from './paths'
import {
  isSafeSkinId,
  loadAllPetSkins,
  resolveBuiltinPetsDir,
  resolveSafeSkinFilePath,
  type LoadedPetSkin
} from './petSkins'
import { getOrFetchPoster, prunePosterCache, warmupPosterCache } from './posterCache'
import { ReminderScheduler } from './scheduler'
import { decryptSecret, encryptSecret } from './secretStore'
import { exportNoteToMarkdown, saveAttachmentFromFile, saveAttachmentPng } from './storage'
import { WinForegroundWatcher, type WinForegroundSample } from './winWatcher'
import {
  bindGlassMaterialGuard,
  clampBubbleRect,
  createBubbleCardWindow,
  createBubbleWindow,
  createCaptureWindow,
  createMainWindow,
  createPetMenuWindow,
  createPetSpeechWindow,
  createPetWindow,
  createSideWindow,
  getVirtualDragBounds,
  positionBubble,
  positionBubbleCard,
  positionPetMenu,
  positionPetSpeech,
  positionSideWindow,
  queryWindowsTransparencyEnabled,
  reapplyAllGlassMaterials,
  refreshWindowMaterialNow,
  setBubbleBounds,
  setPetBounds,
  snapBubbleToDisplay,
  snapPetToDisplay,
  type AppWindows,
  type BubblePos
} from './windows'

// 必须在 app.whenReady() 之前注册受信任自定义协议，供渲染层安全读取本地粘贴截图与桌宠素材
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'remin-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

const HOTKEY_CANDIDATES = ['Alt+Q', 'Ctrl+Shift+Space', 'Alt+Shift+Q', 'Ctrl+Alt+N']

function toAssetUrl(fileName: string): string {
  return `remin-asset://local/${encodeURIComponent(basename(fileName))}`
}

const initialKazumi = detectKazumiPath()
const initialAgyCli = detectAgyCliPath()
const initialAgyCliAvailable = isAgyCliAvailable(initialAgyCli)
const state: AppState = {
  skin: 'acrylic',
  material: 'acrylic',
  opacity: 44,
  dayBoundaryHour: 4,
  todayWorkDate: getWorkDate(new Date(), 4),
  quietEnabled: false,
  quietStart: '23:30',
  quietEnd: '08:00',
  inQuietHours: false,
  allDayReminderIntervalHours: 3,
  allDayEvePreviewEnabled: true,
  bangumiUsername: '',
  hasBangumiToken: false,
  bangumiSyncTypes: ['watching', 'wish', 'on_hold', 'completed'],
  bangumiSyncProgress: null,
  backupInfo: { count: 0, lastBackupFile: null },
  dataDir: '',
  sideOpen: false,
  bubbleExpanded: false,
  bubbleDock: 'right',
  bubbleDragging: false,
  muted: false,
  captureDraft: '',
  captureDraftImage: null,
  alerts: [],
  deferredAlerts: [],
  pendingDelaySec: 0,
  lastFullscreen: { stateCode: 5, label: '尚未检测', isFullscreen: false },
  kazumiPath: initialKazumi,
  hotkey: HOTKEY_CANDIDATES[0],
  hotkeyRegistered: false,
  materialError: null,
  windowsTransparencyEnabled: true,
  autoLaunch: false,
  overdueTasks: [],
  todayTasks: [],
  upcomingTasks: [],
  taskDateCounts: {},
  tasksRevision: 0,
  notes: [],
  archivedNotes: [],
  revisitNote: null,
  anime: [],
  toast: null,
  widgetMode: 'bubble',
  petScale: 'md',
  petSkinId: 'dafeiyu',
  petSkins: [],
  petPatrolEnabled: false,
  petChatterEnabled: true,
  petContextAwareEnabled: true,
  petDock: 'free',
  petDragging: false,
  petOnTaskbar: true,
  petPose: 'idle',
  petFacing: 'right',
  petContextScene: 'normal',
  petSpeech: null,
  petProfile: {
    snacks: 3,
    totalFed: 0,
    totalPets: 0,
    affectionXp: 0,
    affectionLevel: 1,
    companionDays: 1,
    lastActiveWorkDate: null,
    updatedAt: 0
  },
  petFx: null,
  agyQuota: {
    enabled: initialAgyCliAvailable,
    cliPath: initialAgyCli,
    cliAvailable: initialAgyCliAvailable,
    antigravityRunning: false,
    loading: false,
    buckets: [],
    updatedAt: null,
    lastError: null,
    lowThresholdPct: 20,
    notifyLow: true,
    notifyReset: true,
    notifyUrgent: false
  },
  localBridge: {
    enabled: false,
    port: 18765,
    token: '',
    running: false,
    error: null
  },
  cloudSync: {
    enabled: false,
    mode: 'webdav',
    serverUrl: '',
    token: '',
    webdavUrl: '',
    webdavUsername: '',
    webdavPassword: '',
    deviceId: '',
    syncing: false,
    lastSyncAt: null,
    lastError: null
  }
}

let localBridge: ReminNoteLocalBridge | null = null
let cloudSync: ReminNoteCloudSync | null = null
let cloudSyncDebounceTimer: NodeJS.Timeout | null = null
let cloudSyncPollTimer: NodeJS.Timeout | null = null
let cloudSyncStartTimer: NodeJS.Timeout | null = null
let lastSyncedTasksRevision = -1
let lastSyncDirtySignature = ''
let suppressNextCloudSyncSchedule = false

let windows: AppWindows | null = null
let tray: Tray | null = null
let dataPaths: DataPaths | null = null
let db: ReminNoteDb | null = null
let scheduler: ReminderScheduler | null = null
let bangumiToken = ''
let calendarCache: { fetchedAt: number; list: BangumiCandidate[]; map: Map<number, BangumiCandidate> } | null = null
const CALENDAR_TTL_MS = 10 * 60 * 1000
const WIDGET_HIT_TEST_INTERVAL_MS = 80
let widgetHitTestTimer: NodeJS.Timeout | null = null
let lastPetIgnoreMouse = true
let lastBubbleIgnoreMouse = true

function applyPetIgnoreMouse(ignore: boolean): void {
  if (!windows || windows.pet.isDestroyed()) return
  if (lastPetIgnoreMouse === ignore) return
  lastPetIgnoreMouse = ignore
  windows.pet.setIgnoreMouseEvents(ignore, { forward: true })
}

function applyBubbleIgnoreMouse(ignore: boolean): void {
  if (!windows || windows.bubble.isDestroyed()) return
  if (lastBubbleIgnoreMouse === ignore) return
  lastBubbleIgnoreMouse = ignore
  windows.bubble.setIgnoreMouseEvents(ignore, { forward: true })
}

/**
 * 绕过 Windows UIPI 对高完整性提权窗口（如任务管理器、管理员终端）转发鼠标事件的拦截：
 * 主进程以 80ms 间隔读取不受 UIPI 限制的 GetCursorPos，仅在命中状态变化时切换穿透属性。
 */
function syncWidgetHitTestFromCursor(): void {
  if (!windows || petHiddenByLock || petHiddenByFullscreen) return
  const cursor = screen.getCursorScreenPoint()
  if (state.widgetMode === 'pet' && !windows.pet.isDestroyed() && windows.pet.isVisible()) {
    if (petDragging) {
      applyPetIgnoreMouse(false)
      return
    }
    const skin = getCurrentPetSkin()
    const hitBox = skin?.summary.hitBox ?? DEFAULT_PET_HIT_BOX
    const inside = isPointInPetHitBox(
      cursor,
      windows.pet.getBounds(),
      hitBox,
      state.petDock,
      PET_PAD
    )
    applyPetIgnoreMouse(!inside)
  } else if (
    state.widgetMode === 'bubble' &&
    !windows.bubble.isDestroyed() &&
    windows.bubble.isVisible()
  ) {
    if (bubbleDragging) {
      applyBubbleIgnoreMouse(false)
      return
    }
    const inside = isPointInBubbleOrb(
      cursor,
      windows.bubble.getBounds(),
      state.bubbleDock,
      state.alerts.length > 0,
      state.bubbleExpanded || orbHovered
    )
    applyBubbleIgnoreMouse(!inside)
  }
}

function syncWidgetHitTestTimer(): void {
  const shouldRun = !petHiddenByLock && !petHiddenByFullscreen
  if (shouldRun && !widgetHitTestTimer) {
    widgetHitTestTimer = setInterval(syncWidgetHitTestFromCursor, WIDGET_HIT_TEST_INTERVAL_MS)
  } else if (!shouldRun && widgetHitTestTimer) {
    clearInterval(widgetHitTestTimer)
    widgetHitTestTimer = null
  }
}
const AGY_WATCHER_INTERVAL_MS = 60_000
const AGY_AUTO_POLL_INTERVAL_MS = 5 * 60_000

let agyQuotaTimer: NodeJS.Timeout | null = null
let agyQuotaStartTimer: NodeJS.Timeout | null = null
let agyQuotaPollInFlight = false
let agyWatcherTickInFlight = false
let agyNotifiedLowKeys: string[] = []
let agyNotifiedResetKeys: string[] = []
let agyCheckedResetKeys: string[] = []
let agyLastAutoPollAt = 0
let agyWasRunning = false

function getAgyQuotaCachePath(): string {
  return dataPaths ? join(dataPaths.rootDir, 'agy-quota-cache.json') : ''
}

function persistAgyQuotaCache(): void {
  const cachePath = getAgyQuotaCachePath()
  if (!cachePath) return
  saveAgyQuotaCache(cachePath, {
    buckets: state.agyQuota.buckets,
    updatedAt: state.agyQuota.updatedAt,
    notifiedLowKeys: agyNotifiedLowKeys,
    notifiedResetKeys: agyNotifiedResetKeys
  })
}

async function refreshAgyQuota(
  reason: 'manual' | 'process-started' | 'interval' | 'reset-due'
): Promise<AppState['agyQuota']> {
  if (agyQuotaPollInFlight) return state.agyQuota
  agyQuotaPollInFlight = true
  try {
    state.agyQuota.antigravityRunning = await isAntigravityRunning()
    let cliPath = state.agyQuota.cliPath
    if (!isAgyCliAvailable(cliPath)) {
      const detected = detectAgyCliPath()
      if (isAgyCliAvailable(detected)) {
        cliPath = detected
        state.agyQuota.cliPath = detected
        db?.setSetting('agyCliPath', detected)
      }
    }
    state.agyQuota.cliAvailable = isAgyCliAvailable(cliPath)
    if (!state.agyQuota.cliAvailable) {
      state.agyQuota.lastError = '未找到 agy.exe，请在设置中检查 CLI 路径'
      if (reason === 'manual') showToast(state.agyQuota.lastError)
      broadcast()
      return state.agyQuota
    }

    state.agyQuota.loading = true
    broadcast()

    const prevBuckets = state.agyQuota.buckets
    const result = await fetchAgyUsage(cliPath)
    if (result.ok) {
      const now = Date.now()
      state.agyQuota.buckets = result.buckets
      state.agyQuota.updatedAt = now
      state.agyQuota.lastError = null
      agyLastAutoPollAt = now

      const evaluation = evaluateQuotaAlerts(
        prevBuckets,
        result.buckets,
        {
          lowThresholdPct: state.agyQuota.lowThresholdPct,
          notifyLow: state.agyQuota.notifyLow,
          notifyReset: state.agyQuota.notifyReset,
          notifyUrgent: state.agyQuota.notifyUrgent
        },
        agyNotifiedLowKeys,
        agyNotifiedResetKeys,
        now
      )
      agyNotifiedLowKeys = evaluation.nextNotifiedLowKeys
      agyNotifiedResetKeys = evaluation.nextNotifiedResetKeys
      persistAgyQuotaCache()

      for (const ev of evaluation.alerts) {
        void deliverOrDeferAlert({
          id: `quota-${now}-${ev.bucket.id}-${ev.kind}`,
          kind: 'quota',
          title: ev.title,
          sub: ev.sub,
          createdAt: now,
          urgent: ev.urgent
        })
      }

      if (reason === 'manual') {
        showToast('已更新反重力额度')
      }
    } else {
      // 查询失败时保留旧快照不清空，避免界面闪白
      state.agyQuota.lastError = result.error
      if (reason === 'manual') {
        showToast(`反重力额度查询失败：${result.error}`)
      }
    }
    return state.agyQuota
  } finally {
    state.agyQuota.loading = false
    agyQuotaPollInFlight = false
    broadcast()
  }
}

async function tickAgyQuotaWatcher(): Promise<void> {
  if (!state.agyQuota.enabled || agyWatcherTickInFlight) return
  agyWatcherTickInFlight = true
  try {
    const running = await isAntigravityRunning()
    const runningChanged = running !== state.agyQuota.antigravityRunning
    state.agyQuota.antigravityRunning = running
    if (runningChanged) broadcast()

    const now = Date.now()
    if (running) {
      const justStarted = !agyWasRunning && now - agyLastAutoPollAt >= 30_000
      const intervalDue = now - agyLastAutoPollAt >= AGY_AUTO_POLL_INTERVAL_MS
      if (justStarted || intervalDue) {
        await refreshAgyQuota(justStarted ? 'process-started' : 'interval')
      }
    } else if (state.agyQuota.notifyReset) {
      // 反重力未运行期间绝不执行周期轮询，仅在非满额档位越过 reset_time (+15s) 时单次核验
      const dueBuckets = findDueResetBuckets(state.agyQuota.buckets, now, agyCheckedResetKeys)
      if (dueBuckets.length > 0) {
        for (const b of dueBuckets) {
          const key = `${b.id}::${b.resetTime}`
          if (!agyCheckedResetKeys.includes(key)) {
            agyCheckedResetKeys.push(key)
          }
        }
        if (agyCheckedResetKeys.length > 50) {
          agyCheckedResetKeys = agyCheckedResetKeys.slice(-50)
        }
        await refreshAgyQuota('reset-due')
      }
    }

    agyWasRunning = running
  } finally {
    agyWatcherTickInFlight = false
  }
}

function syncAgyQuotaWatcher(): void {
  if (agyQuotaTimer) {
    clearInterval(agyQuotaTimer)
    agyQuotaTimer = null
  }
  if (!state.agyQuota.enabled) return
  agyQuotaTimer = setInterval(() => {
    void tickAgyQuotaWatcher()
  }, AGY_WATCHER_INTERVAL_MS)
}

async function loadScheduleMap(): Promise<Record<string, string>> {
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
  if (!db) return
  let updatedCount = 0
  for (const a of targets) {
    const hit = lookupAnimeScheduleSlot(schedMap, a.bgmSubjectId!)
    if (!hit) continue
    if (hit.airTime === a.airTime && hit.weekday === a.weekday) continue
    const updated = db.updateAnimeSchedule(a.id, { weekday: hit.weekday, airTime: hit.airTime })
    if (updated) updatedCount += 1
  }
  if (updatedCount > 0) {
    syncStateFromDb()
  }
}

async function autoDemoteFinishedAiringAnime(): Promise<void> {
  if (!db) return
  const airing = db.listAnime().filter((a) => a.mode === 'airing')
  if (airing.length === 0) return

  const calMap = await getCalendarMap(false)
  if (!db) return
  const inCalendarIds = new Set(calMap.keys())
  const allowAgeFallback = calMap.size > 0
  let updatedCount = 0

  for (const a of airing) {
    if (shouldAutoMoveAiringToBacklog(a, { inCalendarIds, allowAgeFallback })) {
      const updated = db.updateAnimeSchedule(a.id, { mode: 'backlog' })
      if (updated) updatedCount += 1
    }
  }
  if (updatedCount > 0) {
    syncAndBroadcast()
    scheduleCloudSync()
  }
}

async function getCalendarMap(force = false): Promise<Map<number, BangumiCandidate>> {
  if (!force && calendarCache && Date.now() - calendarCache.fetchedAt < CALENDAR_TTL_MS) {
    return calendarCache.map
  }
  try {
    const list = await fetchCalendar(bangumiToken)
    const enriched = list.map((c) => ({ ...c, mode: 'airing' as const }))
    const map = new Map(enriched.map((c) => [c.subjectId, c]))
    calendarCache = { fetchedAt: Date.now(), list: enriched, map }
    return map
  } catch {
    return calendarCache?.map ?? new Map()
  }
}

async function refreshAiredEpisodesInBackground(
  targets: { id: string; subjectId: number; currentEp: number; inCalendar?: boolean; airDate?: string }[]
): Promise<void> {
  if (!db || targets.length === 0) return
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
          bangumiToken,
          undefined,
          6_000
        )
        if (!db || airedCount <= 0) continue
        const latest = db.getAnimeById(target.id)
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
          db.updateAnimeSchedule(target.id, patch)
          updatedCount += 1
        }
      } catch {
        // 单条章节查询失败或超时静默跳过，不阻塞 UI
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  if (updatedCount > 0 && db) {
    syncAndBroadcast()
  }
}
let toastId = 0
let toastClearTimer: NodeJS.Timeout | null = null
let syncProgressClearTimer: NodeJS.Timeout | null = null
let syncProgressRunId = 0
let delayTimer: NodeJS.Timeout | null = null
let fsPollTimer: NodeJS.Timeout | null = null
let exitCooldownTimer: NodeJS.Timeout | null = null
let bubbleCardOpenTimer: NodeJS.Timeout | null = null
let bubbleCardHideTimer: NodeJS.Timeout | null = null
let orbHovered = false
let cardHovered = false
let petHovered = false
let activePopup: PetPopupMode = 'none'
let savedBubblePos: BubblePos | null = null
let savedPetPos: BubblePos | null = null
let loadedPetSkins: LoadedPetSkin[] = []
let winWatcher: WinForegroundWatcher | null = null
let lastWinWatcherSampleAt = 0
let bubbleDragging = false
let bubbleDragMoved = false
let bubbleDragStartCursorX = 0
let bubbleDragStartCursorY = 0
let bubbleDragStartWinX = 0
let bubbleDragStartWinY = 0
let petDragging = false
let petDragMoved = false
let petDragStartCursorX = 0
let petDragStartCursorY = 0
let petDragStartWinX = 0
let petDragStartWinY = 0
let petPatrolTimer: NodeJS.Timeout | null = null
let petChatterTimer: NodeJS.Timeout | null = null
let petSpeechTimer: NodeJS.Timeout | null = null
let petPoseResetTimer: NodeJS.Timeout | null = null
let petFxClearTimer: NodeJS.Timeout | null = null
let petExitFsTimer: NodeJS.Timeout | null = null
let petSpeechId = 0
let petFxId = 0
let lastDialogueLine: string | null = null
let lastContextChatterAt = 0
let petHiddenByFullscreen = false
let petHiddenByLock = false
const BUBBLE_OPEN_DELAY_MS = 280
const BUBBLE_HIDE_DELAY_MS = 260
const CONTEXT_CHATTER_COOLDOWN_MS = 25 * 60 * 1000
let isQuitting = false

function getCurrentPetSkin(): LoadedPetSkin | null {
  return (
    loadedPetSkins.find((s) => s.summary.id === state.petSkinId) ??
    loadedPetSkins[0] ??
    null
  )
}

function skinHasPeekSprites(skin: LoadedPetSkin | null = getCurrentPetSkin()): boolean {
  if (!skin) return false
  return Boolean(skin.summary.states.peek_left || skin.summary.states.peek_right)
}

function reloadPetSkinsInternal(): void {
  if (!dataPaths) return
  const builtinDir = resolveBuiltinPetsDir(app.isPackaged)
  loadedPetSkins = loadAllPetSkins(builtinDir, dataPaths.petsDir)
  state.petSkins = loadedPetSkins.map((s) => s.summary)
  if (loadedPetSkins.length > 0 && !loadedPetSkins.some((s) => s.summary.id === state.petSkinId)) {
    state.petSkinId = loadedPetSkins[0].summary.id
    db?.setSetting('petSkinId', state.petSkinId)
  }
  if (!skinHasPeekSprites() && state.petDock !== 'free') {
    state.petDock = 'free'
    if (savedPetPos) {
      savedPetPos = { ...savedPetPos, dock: 'free' }
      persistPetPos()
    }
  }
}

function getActiveAnchor(): { win: Electron.BrowserWindow | undefined; dock: typeof state.bubbleDock; size: number; pad: number } {
  if (state.widgetMode === 'pet' && windows && !windows.pet.isDestroyed()) {
    return {
      win: windows.pet,
      dock: state.petDock,
      size: getPetWinSize(state.petScale),
      pad: PET_PAD
    }
  }
  return {
    win: windows?.bubble,
    dock: state.bubbleDock,
    size: BUBBLE_WIN_SIZE,
    pad: BUBBLE_ORB_PAD
  }
}

function persistPetPos(): void {
  if (savedPetPos) {
    db?.setSetting('petPos', JSON.stringify(savedPetPos))
  }
}

function showActiveWidget(): void {
  if (!windows) return
  if (state.widgetMode === 'pet') {
    if (!windows.bubble.isDestroyed()) windows.bubble.hide()
    if (!petHiddenByFullscreen && !petHiddenByLock && !windows.pet.isDestroyed()) {
      const winSize = getPetWinSize(state.petScale)
      // 桌宠已可见时尊重当前屏幕实际位置，避免开关侧边栏/状态刷新跳回旧坐标
      if (!windows.pet.isVisible()) {
        const [px, py] = windows.pet.getPosition()
        const refX = savedPetPos ? savedPetPos.x : px
        const refY = savedPetPos ? savedPetPos.y : py
        const target = snapPetToDisplay(refX, refY, winSize, skinHasPeekSprites())
        setPetBounds(windows.pet, target.x, target.y, winSize)
        savedPetPos = { x: target.x, y: target.y, dock: target.dock }
        state.petDock = target.dock
        state.petOnTaskbar = target.onTaskbar
        windows.pet.setIgnoreMouseEvents(true, { forward: true })
        windows.pet.showInactive()
      }
    }
  } else {
    hidePetPopupsImmediate()
    if (!windows.pet.isDestroyed()) windows.pet.hide()
    if (!state.sideOpen && !petHiddenByFullscreen && !petHiddenByLock && !windows.bubble.isDestroyed()) {
      positionBubble(windows.bubble, savedBubblePos)
      windows.bubble.setIgnoreMouseEvents(true, { forward: true })
      windows.bubble.showInactive()
    }
  }
  syncPetTimers()
}

function hideActiveWidget(): void {
  if (!windows) return
  hideBubbleCardImmediate()
  hidePetPopupsImmediate()
  if (!windows.bubble.isDestroyed()) windows.bubble.hide()
  if (!windows.pet.isDestroyed()) windows.pet.hide()
  syncPetTimers()
}

function hidePetSpeechImmediate(): void {
  if (petSpeechTimer) {
    clearTimeout(petSpeechTimer)
    petSpeechTimer = null
  }
  state.petSpeech = null
  if (activePopup === 'speech') activePopup = 'none'
  if (windows && !windows.petSpeech.isDestroyed() && windows.petSpeech.isVisible()) {
    windows.petSpeech.hide()
  }
}

function hidePetMenuImmediate(): void {
  if (activePopup === 'menu') activePopup = 'none'
  if (windows && !windows.petMenu.isDestroyed() && windows.petMenu.isVisible()) {
    windows.petMenu.hide()
  }
}

function hidePetPopupsImmediate(): void {
  hidePetSpeechImmediate()
  hidePetMenuImmediate()
}

function hideBubbleCardImmediate(): void {
  if (bubbleCardOpenTimer) {
    clearTimeout(bubbleCardOpenTimer)
    bubbleCardOpenTimer = null
  }
  if (bubbleCardHideTimer) {
    clearTimeout(bubbleCardHideTimer)
    bubbleCardHideTimer = null
  }
  orbHovered = false
  cardHovered = false
  petHovered = false
  state.bubbleExpanded = false
  if (activePopup === 'card') activePopup = 'none'
  if (windows && !windows.bubbleCard.isDestroyed() && windows.bubbleCard.isVisible()) {
    windows.bubbleCard.hide()
  }
}

function computeRestingPetPose(): PetPose {
  if (skinHasPeekSprites() && state.petDock === 'left') return 'peek_left'
  if (skinHasPeekSprites() && state.petDock === 'right') return 'peek_right'
  if (state.alerts.length > 0) return 'alert'
  if (state.petContextScene === 'anime') return 'watch_anime'
  if (state.petContextScene === 'late_night') return 'sleep'
  if (canPatrolNow()) return 'walk'
  return 'idle'
}

function triggerTemporaryPetPose(pose: PetPose, durationMs: number): void {
  if (petPoseResetTimer) clearTimeout(petPoseResetTimer)
  state.petPose = pose
  broadcast()
  petPoseResetTimer = setTimeout(() => {
    petPoseResetTimer = null
    if (!petDragging) {
      state.petPose = computeRestingPetPose()
      broadcast()
    }
  }, durationMs)
}

function emitPetFx(kind: PetFxEvent['kind'], label: string): void {
  petFxId += 1
  state.petFx = { id: petFxId, kind, label }
  if (petFxClearTimer) clearTimeout(petFxClearTimer)
  const myId = petFxId
  petFxClearTimer = setTimeout(() => {
    if (state.petFx?.id === myId) {
      state.petFx = null
      broadcast()
    }
  }, 1500)
}

function hasActiveUrgentAlert(): boolean {
  return state.alerts.some((a) => Boolean(a.urgent))
}

function showPetSpeech(
  text: string,
  options: {
    kind: 'chatter' | 'reaction' | 'alert'
    durationMs?: number
    alertId?: string
    alertKind?: 'anime' | 'task' | 'quota'
    urgent?: boolean
    actionLabel?: string
    dismissLabel?: string
    force?: boolean
  }
): void {
  const isUrgent = Boolean(options.urgent)
  // 紧急提醒穿透侧边栏、全屏隐藏与锁屏拦截，确保必弹可见
  if (state.widgetMode !== 'pet') return
  if (!isUrgent && (state.sideOpen || petHiddenByFullscreen || petHiddenByLock)) return
  if (!windows || windows.pet.isDestroyed() || windows.petSpeech.isDestroyed()) return
  // 正在操作右键菜单或悬停快捷卡时，普通台词不抢占用户焦点
  if (!options.force && (activePopup === 'menu' || activePopup === 'card' || petDragging)) return
  if (activePopup === 'card') hideBubbleCardImmediate()
  if (activePopup === 'menu') hidePetMenuImmediate()

  const skin = getCurrentPetSkin()
  const durationMs = options.durationMs ?? (options.kind === 'alert' ? 0 : 4200)
  petSpeechId += 1
  const currentId = petSpeechId
  state.petSpeech = {
    id: currentId,
    text,
    speaker: skin?.summary.name ?? '大肥鱼',
    kind: options.kind,
    alertId: options.alertId,
    alertKind: options.alertKind,
    urgent: isUrgent,
    actionLabel: options.actionLabel,
    dismissLabel: options.dismissLabel,
    expiresAt: durationMs > 0 ? Date.now() + durationMs : null
  }
  activePopup = 'speech'
  const winSize = getPetWinSize(state.petScale)
  positionPetSpeech(
    windows.petSpeech,
    windows.pet,
    state.petDock,
    winSize,
    Boolean(options.actionLabel)
  )
  if (isUrgent) {
    windows.pet.setAlwaysOnTop(true, 'screen-saver')
    windows.pet.showInactive()
    windows.pet.moveTop()
    windows.petSpeech.setAlwaysOnTop(true, 'screen-saver')
  }
  windows.petSpeech.showInactive()
  refreshWindowMaterialNow(windows.petSpeech, state.material, true)
  if (isUrgent) windows.petSpeech.moveTop()
  windows.petSpeech.webContents.invalidate()
  broadcast()

  if (petSpeechTimer) {
    clearTimeout(petSpeechTimer)
    petSpeechTimer = null
  }
  if (durationMs > 0) {
    petSpeechTimer = setTimeout(() => {
      if (petSpeechId === currentId) {
        hidePetSpeechImmediate()
        broadcast()
      }
    }, durationMs)
  }
}

function speakFromBucket(
  bucket: PetDialogueBucket,
  kind: 'chatter' | 'reaction' | 'alert',
  pose?: PetPose,
  durationMs?: number
): void {
  const skin = getCurrentPetSkin()
  if (!skin) return
  const line = pickDialogueLine(skin.dialogue, bucket, lastDialogueLine)
  if (!line) return
  lastDialogueLine = line
  if (pose) triggerTemporaryPetPose(pose, Math.max(1800, durationMs ?? 2400))
  showPetSpeech(line, { kind, durationMs })
}

function canPatrolNow(): boolean {
  return (
    state.widgetMode === 'pet' &&
    state.petPatrolEnabled &&
    Boolean(getCurrentPetSkin()?.summary.hasWalkSheet) &&
    state.petOnTaskbar &&
    state.petDock === 'free' &&
    !petDragging &&
    !petHovered &&
    !state.sideOpen &&
    !petHiddenByFullscreen &&
    !petHiddenByLock &&
    activePopup === 'none' &&
    state.petContextScene !== 'anime' &&
    state.petContextScene !== 'late_night' &&
    state.alerts.length === 0
  )
}

function syncPetTimers(): void {
  // 20 FPS 任务栏底边轻量巡逻（50ms/tick，绝不空转）
  if (canPatrolNow() && !petPatrolTimer) {
    if (state.petPose !== 'walk' && !petPoseResetTimer) {
      state.petPose = 'walk'
      broadcast()
    }
    petPatrolTimer = setInterval(() => {
      if (!canPatrolNow() || !windows || windows.pet.isDestroyed()) {
        if (petPatrolTimer) {
          clearInterval(petPatrolTimer)
          petPatrolTimer = null
        }
        persistPetPos()
        if (state.petPose === 'walk') {
          state.petPose = computeRestingPetPose()
          broadcast()
        }
        return
      }
      const winSize = getPetWinSize(state.petScale)
      const [px, py] = windows.pet.getPosition()
      const { workArea } = screen.getDisplayNearestPoint({
        x: px + winSize / 2,
        y: py + winSize / 2
      })
      const next = stepPetPatrol(px, state.petFacing, PET_PATROL_STEP_PX, winSize, workArea)
      setPetBounds(windows.pet, next.x, py, winSize)
      savedPetPos = { x: next.x, y: py, dock: 'free' }
      let changed = false
      if (state.petPose !== 'walk' && !petPoseResetTimer) {
        state.petPose = 'walk'
        changed = true
      }
      if (next.facing !== state.petFacing) {
        state.petFacing = next.facing
        changed = true
      }
      if (changed) broadcast()
    }, PET_PATROL_TICK_MS)
  } else if (!canPatrolNow() && petPatrolTimer) {
    clearInterval(petPatrolTimer)
    petPatrolTimer = null
    persistPetPos()
    if (state.petPose === 'walk') {
      state.petPose = computeRestingPetPose()
      broadcast()
    }
  }

  // 低频随机玩梗闲聊（18–26 分钟一次；安静陪看/全屏/免打扰时停发）
  const shouldChatter =
    state.widgetMode === 'pet' &&
    state.petChatterEnabled &&
    !state.sideOpen &&
    !petHiddenByFullscreen &&
    !petHiddenByLock &&
    !state.inQuietHours &&
    state.petContextScene !== 'anime'
  if (shouldChatter && !petChatterTimer) {
    const delayMs = (18 + Math.random() * 8) * 60 * 1000
    petChatterTimer = setTimeout(() => {
      petChatterTimer = null
      if (
        state.widgetMode === 'pet' &&
        state.petChatterEnabled &&
        activePopup === 'none' &&
        state.petContextScene !== 'anime' &&
        !state.inQuietHours &&
        !petHiddenByFullscreen &&
        !petHiddenByLock
      ) {
        speakFromBucket('idleChatter', 'chatter', undefined, 4500)
      }
      syncPetTimers()
    }, delayMs)
  } else if (!shouldChatter && petChatterTimer) {
    clearTimeout(petChatterTimer)
    petChatterTimer = null
  }

  syncWidgetHitTestTimer()
}

function switchWidgetMode(mode: WidgetMode): void {
  if (state.widgetMode === mode) return

  // 原地坐标交接：基于当前挂件的真实位置与贴边态计算新形态位置，不跳回另一形态的历史旧坐标
  const prevMode = state.widgetMode
  const fromSize = prevMode === 'pet' ? getPetWinSize(state.petScale) : BUBBLE_WIN_SIZE
  const fromDock = prevMode === 'pet' ? state.petDock : state.bubbleDock
  let fromPos: { x: number; y: number } | null = null
  if (prevMode === 'pet') {
    if (windows && !windows.pet.isDestroyed()) {
      const [x, y] = windows.pet.getPosition()
      fromPos = { x, y }
    } else if (savedPetPos) {
      fromPos = { x: savedPetPos.x, y: savedPetPos.y }
    }
  } else {
    if (windows && !windows.bubble.isDestroyed()) {
      const [x, y] = windows.bubble.getPosition()
      fromPos = { x, y }
    } else if (savedBubblePos) {
      fromPos = { x: savedBubblePos.x, y: savedBubblePos.y }
    }
  }

  state.widgetMode = mode
  db?.setSetting('widgetMode', mode)

  if (fromPos) {
    const { workArea } = screen.getDisplayNearestPoint({
      x: fromPos.x + fromSize / 2,
      y: fromPos.y + fromSize / 2
    })
    if (mode === 'pet') {
      const petSize = getPetWinSize(state.petScale)
      const raw = transferWidgetPosition(
        { x: fromPos.x, y: fromPos.y, dock: fromDock },
        fromSize,
        petSize,
        workArea,
        PET_PAD
      )
      const snapped = snapPetToDisplay(raw.x, raw.y, petSize, skinHasPeekSprites())
      savedPetPos = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      state.petDock = snapped.dock
      state.petOnTaskbar = snapped.onTaskbar
      state.petPose = computeRestingPetPose()
      persistPetPos()
      if (windows && !windows.pet.isDestroyed()) {
        setPetBounds(windows.pet, snapped.x, snapped.y, petSize)
      }
    } else {
      const raw = transferWidgetPosition(
        { x: fromPos.x, y: fromPos.y, dock: fromDock },
        fromSize,
        BUBBLE_WIN_SIZE,
        workArea,
        BUBBLE_ORB_PAD
      )
      const snapped = snapBubbleToDisplay(raw.x, raw.y)
      savedBubblePos = snapped
      state.bubbleDock = snapped.dock
      db?.setSetting('bubblePos', JSON.stringify(snapped))
    }
  }

  hideBubbleCardImmediate()
  hidePetPopupsImmediate()
  showActiveWidget()
  syncWinWatcher()
  refreshTrayMenu()
  showToast(mode === 'pet' ? '已切换为 AI 娘桌宠模式' : '已切回极简悬浮球模式')
  broadcast()
}

function rewardPetForAction(
  snacks: number,
  xp: number,
  bucket: PetDialogueBucket,
  fxLabel: string
): void {
  if (!db) return
  state.petProfile = db.grantPetSnacks(snacks, xp)
  refreshTrayMenu()
  if (state.widgetMode === 'pet' && !petHiddenByFullscreen && !petHiddenByLock) {
    emitPetFx('snack', fxLabel)
    if (state.petContextScene !== 'anime' && !state.inQuietHours) {
      speakFromBucket(bucket, 'reaction', 'eat', 3400)
    } else {
      broadcast()
    }
  }
}

function clampWidgetsToDisplays(): void {
  if (!windows) return
  if (!windows.bubble.isDestroyed()) {
    const [bx, by] = windows.bubble.getPosition()
    const snapped = snapBubbleToDisplay(bx, by)
    setBubbleBounds(windows.bubble, snapped.x, snapped.y)
    savedBubblePos = snapped
    state.bubbleDock = snapped.dock
  }
  if (!windows.pet.isDestroyed()) {
    const winSize = getPetWinSize(state.petScale)
    const [px, py] = windows.pet.getPosition()
    const snapped = snapPetToDisplay(px, py, winSize, skinHasPeekSprites())
    setPetBounds(windows.pet, snapped.x, snapped.y, winSize)
    savedPetPos = { x: snapped.x, y: snapped.y, dock: snapped.dock }
    state.petDock = snapped.dock
    state.petOnTaskbar = snapped.onTaskbar
  }
  broadcast()
}

function handleForegroundSample(sample: WinForegroundSample): void {
  lastWinWatcherSampleAt = Date.now()
  state.lastFullscreen = {
    stateCode: sample.stateCode,
    label: sample.isFullscreen ? '全屏应用占用' : '正常桌面',
    isFullscreen: sample.isFullscreen
  }

  // 全屏自动隐藏与退出恢复
  if (sample.isFullscreen && !petHiddenByFullscreen) {
    if (petExitFsTimer) {
      clearTimeout(petExitFsTimer)
      petExitFsTimer = null
    }
    petHiddenByFullscreen = true
    if (!hasActiveUrgentAlert()) {
      hidePetPopupsImmediate()
      hideBubbleCardImmediate()
      if (state.widgetMode === 'pet' && windows && !windows.pet.isDestroyed()) {
        windows.pet.hide()
      } else if (state.widgetMode === 'bubble' && windows && !windows.bubble.isDestroyed()) {
        windows.bubble.hide()
      }
    }
    syncPetTimers()
    broadcast()
    return
  }
  if (!sample.isFullscreen && petHiddenByFullscreen) {
    if (!petExitFsTimer) {
      petExitFsTimer = setTimeout(() => {
        petExitFsTimer = null
        petHiddenByFullscreen = false
        if (!petHiddenByLock) {
          showActiveWidget()
        }
        if (!state.inQuietHours) void flushDeferredAlerts('已退出全屏')
        broadcast()
      }, 3000)
    }
  }

  if (!state.petContextAwareEnabled) {
    if (state.petContextScene !== 'normal') {
      state.petContextScene = 'normal'
      if (!petPoseResetTimer && !petDragging) state.petPose = computeRestingPetPose()
      syncPetTimers()
      broadcast()
    }
    return
  }

  const nextScene: PetContextScene = classifyForegroundContext({
    isFullscreen: sample.isFullscreen,
    processName: sample.processName,
    title: sample.title,
    now: new Date(),
    dayBoundaryHour: state.dayBoundaryHour
  })
  if (nextScene !== state.petContextScene) {
    state.petContextScene = nextScene
    if (nextScene === 'anime') {
      // Kazumi 看番：立刻停止闲聊与巡逻，切安静陪看态不挡字幕
      hidePetSpeechImmediate()
    }
    if (!petPoseResetTimer && !petDragging) {
      state.petPose = computeRestingPetPose()
    }
    const now = Date.now()
    if (
      state.widgetMode === 'pet' &&
      state.petChatterEnabled &&
      !state.inQuietHours &&
      !petHiddenByFullscreen &&
      (nextScene === 'coding' || nextScene === 'video' || nextScene === 'late_night') &&
      now - lastContextChatterAt >= CONTEXT_CHATTER_COOLDOWN_MS
    ) {
      lastContextChatterAt = now
      const bucket: PetDialogueBucket =
        nextScene === 'coding' ? 'coding' : nextScene === 'video' ? 'video' : 'lateNight'
      speakFromBucket(bucket, 'chatter', undefined, 4200)
    }
    syncPetTimers()
    broadcast()
  }
}

function syncWinWatcher(): void {
  const needed = process.platform === 'win32'
  if (needed && !winWatcher) {
    winWatcher = new WinForegroundWatcher((sample) => handleForegroundSample(sample))
    winWatcher.start()
  } else if (!needed && winWatcher) {
    winWatcher.stop()
    winWatcher = null
  }
}

function syncStateFromDb(): void {
  if (!db) return
  const now = new Date()
  state.todayWorkDate = getWorkDate(now, state.dayBoundaryHour)
  state.inQuietHours = isWithinQuietHours(now, state.quietEnabled, state.quietStart, state.quietEnd)
  const buckets = db.listTasksByBuckets(state.todayWorkDate)
  state.overdueTasks = buckets.overdueTasks
  state.todayTasks = buckets.todayTasks
  state.upcomingTasks = buckets.upcomingTasks
  state.taskDateCounts = db.listTaskDateCounts()
  state.tasksRevision = db.getTasksRevision()
  state.notes = db.listActiveNotes()
  state.archivedNotes = db.listArchivedNotes(20)
  state.revisitNote = db.pickRevisitNote(now.getTime())
  state.anime = db.listAnime()
  state.petProfile = db.recordPetCompanionDay(state.todayWorkDate, now.getTime())

  // 监测到本地任务/闪念/番剧/同步设置任意变化时自动防抖推送云端（零遗漏覆盖）
  const notesSig = `${state.notes.length}:${Math.max(0, ...state.notes.map((n) => n.updatedAt))}:${state.archivedNotes.length}`
  const animeSig = `${state.anime.length}:${Math.max(0, ...state.anime.map((a) => a.updatedAt))}`
  const settingsSig = `${state.dayBoundaryHour}|${state.quietEnabled}|${state.quietStart}|${state.quietEnd}|${state.allDayReminderIntervalHours}|${state.allDayEvePreviewEnabled}|${state.bangumiUsername}|${state.hasBangumiToken}|${state.bangumiSyncTypes.join(',')}`
  const dirtySig = `${state.tasksRevision}#${notesSig}#${animeSig}#${settingsSig}`
  if (!suppressNextCloudSyncSchedule && lastSyncDirtySignature && dirtySig !== lastSyncDirtySignature) {
    scheduleCloudSync()
  }
  lastSyncDirtySignature = dirtySig
  lastSyncedTasksRevision = state.tasksRevision
}

function buildRedactedState(): AppState {
  return {
    ...state,
    localBridge: { ...state.localBridge, token: '' },
    cloudSync: { ...state.cloudSync, token: '', webdavPassword: '' }
  }
}

function broadcast(): void {
  if (!windows) return
  const redacted = buildRedactedState()
  for (const win of [
    windows.bubble,
    windows.bubbleCard,
    windows.side,
    windows.capture,
    windows.pet,
    windows.petSpeech,
    windows.petMenu
  ]) {
    if (!win.isDestroyed()) win.webContents.send('state:update', redacted)
  }
  if (!windows.main.isDestroyed()) {
    windows.main.webContents.send('state:update', state)
  }
}

function syncAndBroadcast(): void {
  syncStateFromDb()
  broadcast()
}

function sendChime(urgent = false): void {
  if ((!urgent && state.muted) || !windows) return
  const candidate =
    state.widgetMode === 'pet' && !windows.pet.isDestroyed() ? windows.pet : windows.bubble
  const target = !candidate.isDestroyed() ? candidate : windows.main
  if (target && !target.isDestroyed()) target.webContents.send('alert:chime', urgent)
}

function showToast(message: string, undoAction?: UndoAction): void {
  toastId += 1
  state.toast = { id: toastId, message, undoAction }
  broadcast()
  if (toastClearTimer) clearTimeout(toastClearTimer)
  const currentId = toastId
  const durationMs = undoAction ? 5000 : 2600
  toastClearTimer = setTimeout(() => {
    if (state.toast?.id === currentId) {
      state.toast = null
      broadcast()
    }
  }, durationMs)
}

function warmupWatchingPosters(): void {
  if (!dataPaths) return
  const urls = state.anime
    .filter((a) => a.collectionStatus === 'watching')
    .map((a) => a.posterUrl)
  void warmupPosterCache(dataPaths.postersDir, urls, 4, (u, init) =>
    net.fetch(u instanceof URL ? u.href : u, init)
  )
}

function setSideOpen(open: boolean): void {
  state.sideOpen = open
  if (!windows) return
  if (open) {
    hideBubbleCardImmediate()
    hidePetPopupsImmediate()
    if (state.widgetMode === 'pet') {
      // 桌宠模式下展开侧边栏时保留宠物原地停步陪伴，不再隐藏或丢失位置
      if (!windows.pet.isDestroyed()) {
        const [px, py] = windows.pet.getPosition()
        savedPetPos = { x: px, y: py, dock: state.petDock }
        persistPetPos()
      }
    } else {
      if (!windows.bubble.isDestroyed()) windows.bubble.hide()
    }
    const anchor = getActiveAnchor()
    positionSideWindow(windows.side, anchor.dock, anchor.win, anchor.size)
    windows.side.show()
    windows.side.moveTop()
    windows.side.focus()
    syncPetTimers()
  } else {
    hideBubbleCardImmediate()
    hidePetPopupsImmediate()
    windows.side.hide()
    if (state.widgetMode === 'pet') {
      // 关闭侧边栏保持桌宠原地不动，仅按当前状态恢复巡逻
      if (!petHiddenByFullscreen && !petHiddenByLock && !windows.pet.isDestroyed() && !windows.pet.isVisible()) {
        showActiveWidget()
      }
      state.petPose = computeRestingPetPose()
      syncPetTimers()
    } else {
      showActiveWidget()
    }
  }
  broadcast()
}

function syncFullscreenHideAfterAlertChange(): void {
  if (!petHiddenByFullscreen || hasActiveUrgentAlert() || !windows) return
  hidePetPopupsImmediate()
  hideBubbleCardImmediate()
  if (state.widgetMode === 'pet' && !windows.pet.isDestroyed()) {
    windows.pet.hide()
  } else if (state.widgetMode === 'bubble' && !windows.bubble.isDestroyed()) {
    windows.bubble.hide()
  }
  syncPetTimers()
}

function cleanupAfterAlertResolved(): void {
  // 若桌宠气泡中展示的提醒已被主窗口完成/删除/清空，立即关闭残留气泡并复位姿态
  if (
    state.petSpeech?.kind === 'alert' &&
    (!state.petSpeech.alertId || !state.alerts.some((a) => a.id === state.petSpeech?.alertId))
  ) {
    hidePetSpeechImmediate()
    state.petPose = computeRestingPetPose()
  }
  // 悬浮球模式下所有紧急提醒处理完毕且鼠标未悬停时，自动收起主动弹出的提醒卡片
  if (
    state.widgetMode === 'bubble' &&
    !hasActiveUrgentAlert() &&
    !orbHovered &&
    !cardHovered &&
    windows &&
    !windows.bubbleCard.isDestroyed() &&
    windows.bubbleCard.isVisible()
  ) {
    hideBubbleCardImmediate()
  }
  syncFullscreenHideAfterAlertChange()
}

function deliverAlert(item: AlertItem): void {
  const isUrgent = Boolean(item.urgent)
  state.alerts.unshift(item)
  if (state.alerts.length > 5) state.alerts.pop()

  if (windows && (isUrgent || !state.sideOpen)) {
    if (isUrgent && state.widgetMode === 'pet' && !windows.pet.isDestroyed()) {
      windows.pet.setAlwaysOnTop(true, 'screen-saver')
      windows.pet.showInactive()
      windows.pet.moveTop()
    } else if (isUrgent && state.widgetMode === 'bubble' && !windows.bubble.isDestroyed()) {
      positionBubble(windows.bubble, savedBubblePos)
      windows.bubble.setAlwaysOnTop(true, 'screen-saver')
      windows.bubble.showInactive()
      windows.bubble.moveTop()
    } else {
      showActiveWidget()
    }
  }

  if (state.widgetMode === 'pet' && (isUrgent || !state.sideOpen)) {
    state.petPose = 'alert'
    const skin = getCurrentPetSkin()
    const bucket: PetDialogueBucket = item.kind === 'anime' ? 'alertAnime' : 'alertTask'
    const picked = skin ? pickDialogueLine(skin.dialogue, bucket) : null
    const alertLabel = item.kind === 'anime' ? `《${item.title}》` : item.title
    const line =
      item.kind === 'quota'
        ? isUrgent
          ? `【紧急】${item.title}`
          : `${item.title}（${item.sub}）`
        : isUrgent
          ? `【紧急】${item.title}`
          : picked
            ? `${picked} · ${alertLabel}`
            : item.kind === 'anime'
              ? `新番更新：${alertLabel}`
              : `计划到点：${alertLabel}`
    showPetSpeech(line, {
      kind: 'alert',
      alertId: item.id,
      alertKind: item.kind,
      urgent: isUrgent,
      actionLabel: item.allDayScope === 'eve'
        ? '查看计划'
        : item.isSummary
          ? '打开日程'
          : item.kind === 'quota'
            ? '查看额度'
            : item.kind === 'anime'
              ? state.kazumiPath
                ? '在 Kazumi 观看'
                : '看番'
              : '标记完成',
      dismissLabel:
        item.allDayScope === 'single' || item.allDayScope === 'summary' ? '今日静默' : '知道了',
      durationMs: 0,
      force: true
    })
  } else if (isUrgent && state.widgetMode === 'bubble' && windows && !windows.bubbleCard.isDestroyed()) {
    // 悬浮球模式下紧急提醒无需悬停，直接弹出置顶卡片并锁定 activePopup
    positionBubbleCard(windows.bubbleCard, windows.bubble, state.bubbleDock)
    windows.bubbleCard.setAlwaysOnTop(true, 'screen-saver')
    windows.bubbleCard.showInactive()
    refreshWindowMaterialNow(windows.bubbleCard, state.material, true)
    windows.bubbleCard.moveTop()
    windows.bubbleCard.webContents.invalidate()
    activePopup = 'card'
    state.bubbleExpanded = true
  }

  // 紧急提醒额外叠加 Windows 原生高优先级系统通知作为双保险
  if (isUrgent && Notification.isSupported()) {
    try {
      const notif = new Notification({
        title: `【紧急提醒】${item.title}`,
        body: item.sub,
        urgency: 'critical',
        silent: false
      })
      notif.on('click', () => openMain(item.kind === 'quota' ? 'settings' : 'schedule'))
      notif.show()
    } catch {
      // 系统通知异常不阻断应用内强提醒
    }
  }

  sendChime(isUrgent)
  broadcast()
}

function muteAllDayAlertToday(item: AlertItem): void {
  if (!db) return
  const targetWorkDate = item.allDayWorkDate ?? state.todayWorkDate
  const untilMs = getNextWorkDayStartTimestamp(targetWorkDate, state.dayBoundaryHour)
  if (item.urgent && item.taskId) {
    db.snoozeReminder('task', item.taskId, untilMs)
    showToast('该紧急全天计划今日已静默')
  } else {
    db.snoozeReminder('allday', `digest::${targetWorkDate}`, untilMs)
    db.setSetting('allDayMutedWorkDate', targetWorkDate)
    scheduleCloudSync()
    showToast('今日全天计划提醒已静默，明天换日后再兜底')
  }
}

async function getFullscreenStateCached(): Promise<AppState['lastFullscreen']> {
  if (winWatcher && lastWinWatcherSampleAt > 0 && Date.now() - lastWinWatcherSampleAt < 6500) {
    return state.lastFullscreen
  }
  const info = await queryFullscreenState()
  state.lastFullscreen = info
  return info
}

async function flushDeferredAlerts(toastLabel: string): Promise<void> {
  if (state.deferredAlerts.length === 0) return
  const fsInfo = await getFullscreenStateCached()
  if (fsInfo.isFullscreen) {
    startFullscreenWatcher()
    broadcast()
    return
  }
  const nowMs = Date.now()
  const queued = state.deferredAlerts.splice(0, state.deferredAlerts.length)
  for (const item of queued.reverse()) {
    // 系统静默补弹后从真正可见的时刻重新起算复提醒间隔
    if (item.allDayScope === 'single' && item.urgent && item.taskId && db) {
      db.markReminderFired('task', item.taskId, nowMs)
    } else if (
      (item.allDayScope === 'single' || item.allDayScope === 'summary') &&
      !item.urgent &&
      item.allDayWorkDate &&
      db
    ) {
      db.markReminderFired('allday', `digest::${item.allDayWorkDate}`, nowMs)
    }
    deliverAlert(item)
  }
  showToast(`${toastLabel}，补弹 ${queued.length} 条提醒`)
}

async function deliverOrDeferAlert(item: AlertItem, normalToast?: string): Promise<void> {
  // 紧急提醒无视免打扰时段、全屏应用占用与应用内静音，立即穿透弹出
  if (item.urgent) {
    deliverAlert(item)
    showToast(`紧急提醒已触发：${item.title}`)
    return
  }
  state.inQuietHours = isWithinQuietHours(
    new Date(),
    state.quietEnabled,
    state.quietStart,
    state.quietEnd
  )
  if (state.inQuietHours) {
    state.deferredAlerts.push(item)
    broadcast()
    return
  }
  const fsInfo = await getFullscreenStateCached()
  if (fsInfo.isFullscreen) {
    state.deferredAlerts.push(item)
    showToast('检测到全屏应用，提醒已静默排队')
    startFullscreenWatcher()
    broadcast()
  } else {
    deliverAlert(item)
    if (normalToast) showToast(normalToast)
  }
}

function startFullscreenWatcher(): void {
  if (fsPollTimer) return
  fsPollTimer = setInterval(async () => {
    const info = await getFullscreenStateCached()
    if (!info.isFullscreen) {
      if (fsPollTimer) {
        clearInterval(fsPollTimer)
        fsPollTimer = null
      }
      if (exitCooldownTimer) clearTimeout(exitCooldownTimer)
      // 退出全屏 3 秒后再温柔点亮半藏气泡
      exitCooldownTimer = setTimeout(() => {
        if (!state.inQuietHours) {
          void flushDeferredAlerts('已退出全屏')
        }
      }, 3000)
    }
    broadcast()
  }, 2000)
}

async function scheduleAlert(kind: 'anime' | 'task', delaySec = 0): Promise<void> {
  const nextTask = state.todayTasks.find((t) => t.status === 'open') ?? state.overdueTasks[0]
  const targetAnime =
    state.anime.find((a) => a.collectionStatus === 'watching' && a.mode === 'airing') ??
    state.anime.find((a) => a.collectionStatus === 'watching') ??
    state.anime[0]

  const item: AlertItem =
    kind === 'anime'
      ? targetAnime
        ? {
            id: `a-${Date.now()}`,
            kind: 'anime',
            animeId: targetAnime.id,
            poster: targetAnime.posterKey,
            posterUrl: targetAnime.posterUrl,
            title: targetAnime.title,
            sub:
              targetAnime.mode === 'airing'
                ? `第 ${Math.max(1, targetAnime.currentEp)} 集 · ${computeSubReadySlot(targetAnime.weekday, targetAnime.airTime, targetAnime.subOffsetMin).displayHint}`
                : `已看 ${targetAnime.watchedEp}/${targetAnime.totalEp} 集`,
            createdAt: Date.now()
          }
        : {
            id: `a-${Date.now()}`,
            kind: 'anime',
            title: '暂无已订阅番剧',
            sub: '请先在「追番雷达」同步或订阅番剧',
            createdAt: Date.now()
          }
      : {
          id: `t-${Date.now()}`,
          kind: 'task',
          taskId: nextTask?.id,
          title: nextTask ? `${nextTask.startTime ?? '全天'} ${nextTask.title}` : '今日暂无待办计划',
          sub: nextTask ? '到点提醒 · 悬停气泡直接完成或推迟' : '可在「日程」或按快录热键添加计划',
          createdAt: Date.now()
        }

  const runDelivery = async (): Promise<void> => {
    await deliverOrDeferAlert(
      item,
      kind === 'anime' ? '半藏气泡已切换为新番封面' : '半藏气泡已切换为计划提醒'
    )
  }

  if (delaySec <= 0) {
    await runDelivery()
    return
  }

  if (delayTimer) clearInterval(delayTimer)
  state.pendingDelaySec = delaySec
  broadcast()
  delayTimer = setInterval(() => {
    state.pendingDelaySec -= 1
    if (state.pendingDelaySec <= 0) {
      if (delayTimer) clearInterval(delayTimer)
      delayTimer = null
      state.pendingDelaySec = 0
      void runDelivery()
    } else {
      broadcast()
    }
  }, 1000)
}

function toggleCapture(): void {
  if (!windows) return
  if (windows.capture.isVisible()) {
    windows.capture.hide()
  } else {
    hideBubbleCardImmediate()
    windows.capture.show()
    windows.capture.moveTop()
    windows.capture.focus()
    windows.capture.webContents.send('capture:focus')
  }
}

function openMain(page?: string): void {
  if (!windows) return
  if (page) windows.main.webContents.send('main:page', page)
  if (!windows.main.isVisible()) windows.main.show()
  if (windows.main.isMinimized()) windows.main.restore()
  windows.main.focus()
}

async function openKazumi(title?: string, bgmSubjectId?: number | null): Promise<void> {
  const configured = state.kazumiPath.trim()
  let target = configured
  if (target && !isKazumiPathAvailable(target)) {
    const detected = detectKazumiPath()
    if (isKazumiPathAvailable(detected)) {
      target = detected
      state.kazumiPath = detected
      db?.setSetting('kazumiPath', detected)
      broadcast()
    } else {
      target = ''
    }
  }

  // 仅在检测到可用外部播放器（Kazumi）时尝试协议或可执行文件唤起，避免未安装时弹出系统“选择应用”对话框
  if (target) {
    const deepLink = buildKazumiDeepLink({ bgmSubjectId, title })
    if (deepLink) {
      try {
        await shell.openExternal(deepLink)
        showToast(
          deepLink.startsWith('kazumi://bangumi/')
            ? title
              ? `正在打开 Kazumi《${title}》详情页`
              : '正在打开 Kazumi 番剧详情页'
            : title
              ? `正在 Kazumi 中搜索《${title}》`
              : '正在打开 Kazumi'
        )
        return
      } catch {
        // 协议未注册（例如纯便携版 .exe）时回退到本地可执行文件启动并透传 URI
      }
    }

    if (launchKazumiExecutable(target, deepLink)) {
      showToast(title ? `正在打开 Kazumi 观看《${title}》` : '已打开 Kazumi')
      return
    }
  }

  // 未配置或未检测到 Kazumi 时，静默回退打开 Bangumi 网页详情/搜索页
  const webPath =
    typeof bgmSubjectId === 'number' && Number.isFinite(bgmSubjectId) && bgmSubjectId > 0
      ? `/subject/${Math.floor(bgmSubjectId)}`
      : title && title.trim()
        ? `/subject_search/${encodeURIComponent(title.trim())}?cat=2`
        : '/'
  const resolved = await resolveBangumiWebUrl(webPath)
  await shell.openExternal(resolved.url)
}

// 同步 Electron nativeTheme，避免 Windows 浅色模式下 DWM acrylic 绘出亮灰底配白字
function syncNativeTheme(skin: SkinId): void {
  nativeTheme.themeSource = skin === 'mica' ? 'light' : 'dark'
}

function registerCaptureHotkey(): void {
  globalShortcut.unregisterAll()
  state.hotkey = HOTKEY_CANDIDATES[0]
  state.hotkeyRegistered = false
  for (const candidate of HOTKEY_CANDIDATES) {
    if (globalShortcut.register(candidate, toggleCapture)) {
      state.hotkey = candidate
      state.hotkeyRegistered = true
      return
    }
  }
}

function loadSettingsFromDb(): void {
  if (!db) return
  const saved = db.getSettings()
  if (saved['skin'] === 'mica' || saved['skin'] === 'acrylic' || saved['skin'] === 'dusk') {
    state.skin = saved['skin']
  }
  if (saved['material'] === 'acrylic' || saved['material'] === 'mica' || saved['material'] === 'none') {
    state.material = saved['material']
  }
  const op = Number(saved['opacity'])
  if (Number.isFinite(op) && op >= 30 && op <= 75) state.opacity = Math.round(op)
  state.muted = saved['muted'] === '1'
  state.dayBoundaryHour = parseDayBoundaryHour(saved['dayBoundaryHour'], 4)
  state.quietEnabled = saved['quietEnabled'] === '1'
  if (saved['quietStart'] && /^\d{2}:\d{2}$/.test(saved['quietStart'])) {
    state.quietStart = saved['quietStart']
  }
  if (saved['quietEnd'] && /^\d{2}:\d{2}$/.test(saved['quietEnd'])) {
    state.quietEnd = saved['quietEnd']
  }
  state.inQuietHours = isWithinQuietHours(
    new Date(),
    state.quietEnabled,
    state.quietStart,
    state.quietEnd
  )
  state.bangumiUsername = saved['bangumiUsername'] ?? ''
  const rawBgmToken = saved['bangumiToken'] ?? ''
  bangumiToken = decryptSecret(rawBgmToken)
  if (rawBgmToken && !rawBgmToken.startsWith('enc:') && bangumiToken && db) {
    db.setSetting('bangumiToken', encryptSecret(bangumiToken))
  }
  state.hasBangumiToken = Boolean(bangumiToken)
  if (saved['bangumiSyncTypes']) {
    const valid = saved['bangumiSyncTypes']
      .split(',')
      .map((s) => s.trim())
      .filter(
        (s): s is AnimeCollectionStatus =>
          s === 'watching' || s === 'wish' || s === 'on_hold' || s === 'completed'
      )
    if (valid.length > 0) state.bangumiSyncTypes = valid
  }
  if (saved['kazumiPath'] !== undefined) {
    const savedKazumi = saved['kazumiPath'].trim()
    if (!savedKazumi) {
      // 用户显式清空外部播放器时保持为空，不自动回填
      state.kazumiPath = ''
    } else if (isKazumiPathAvailable(savedKazumi)) {
      state.kazumiPath = savedKazumi
    } else {
      const detected = detectKazumiPath()
      if (isKazumiPathAvailable(detected)) {
        state.kazumiPath = detected
        db.setSetting('kazumiPath', detected)
      } else {
        state.kazumiPath = ''
      }
    }
  } else {
    const detected = detectKazumiPath()
    state.kazumiPath = isKazumiPathAvailable(detected) ? detected : ''
    if (state.kazumiPath) db.setSetting('kazumiPath', state.kazumiPath)
  }
  if (saved['bubblePos']) {
    try {
      const parsed = JSON.parse(saved['bubblePos']) as Partial<BubblePos>
      if (
        typeof parsed.x === 'number' &&
        Number.isFinite(parsed.x) &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.y) &&
        (parsed.dock === 'left' || parsed.dock === 'right' || parsed.dock === 'free')
      ) {
        const snapped = snapBubbleToDisplay(parsed.x, parsed.y)
        savedBubblePos = snapped
        state.bubbleDock = snapped.dock
      }
    } catch {
      // 忽略损坏的位置配置
    }
  } else if (saved['bubbleY'] !== undefined) {
    const by = Number(saved['bubbleY'])
    if (Number.isFinite(by)) {
      const { workArea } = screen.getPrimaryDisplay()
      savedBubblePos = { x: workArea.x + workArea.width - 96 + 20, y: by, dock: 'right' }
      state.bubbleDock = 'right'
    }
  }
  state.autoLaunch = app.isPackaged ? app.getLoginItemSettings().openAtLogin : false

  // 加载桌宠偏好与持久化坐标（与悬浮球坐标独立存储）
  if (saved['widgetMode'] === 'pet' || saved['widgetMode'] === 'bubble') {
    state.widgetMode = saved['widgetMode']
  }
  if (saved['petScale'] === 'sm' || saved['petScale'] === 'md' || saved['petScale'] === 'lg') {
    state.petScale = saved['petScale']
  }
  if (saved['petSkinId']) state.petSkinId = saved['petSkinId']
  if (saved['petPatrolEnabled'] !== undefined) state.petPatrolEnabled = saved['petPatrolEnabled'] === '1'
  if (saved['petChatterEnabled'] !== undefined) state.petChatterEnabled = saved['petChatterEnabled'] === '1'
  if (saved['petContextAwareEnabled'] !== undefined) {
    state.petContextAwareEnabled = saved['petContextAwareEnabled'] === '1'
  }
  if (saved['petPos']) {
    try {
      const parsed = JSON.parse(saved['petPos']) as Partial<BubblePos>
      if (
        typeof parsed.x === 'number' &&
        Number.isFinite(parsed.x) &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.y) &&
        (parsed.dock === 'left' || parsed.dock === 'right' || parsed.dock === 'free')
      ) {
        // 此处皮肤尚未加载，先暂存原始坐标，待 reloadPetSkinsInternal() 完成后再按真实探头能力执行吸附
        savedPetPos = { x: parsed.x, y: parsed.y, dock: parsed.dock }
        state.petDock = parsed.dock
      }
    } catch {
      // 忽略损坏的桌宠位置配置
    }
  }

  // 加载反重力（Antigravity）额度检测配置
  if (saved['agyCliPath'] && isAgyCliAvailable(saved['agyCliPath'])) {
    state.agyQuota.cliPath = saved['agyCliPath']
    state.agyQuota.cliAvailable = true
  } else {
    const detectedAgy = detectAgyCliPath()
    state.agyQuota.cliPath = detectedAgy || saved['agyCliPath'] || ''
    state.agyQuota.cliAvailable = isAgyCliAvailable(detectedAgy)
    if (isAgyCliAvailable(detectedAgy)) {
      db.setSetting('agyCliPath', detectedAgy)
    }
  }
  if (saved['agyQuotaEnabled'] !== undefined) {
    state.agyQuota.enabled = saved['agyQuotaEnabled'] === '1'
  } else {
    state.agyQuota.enabled = state.agyQuota.cliAvailable
  }
  const threshold = Number(saved['agyLowThresholdPct'])
  if (threshold === 10 || threshold === 20 || threshold === 30) {
    state.agyQuota.lowThresholdPct = threshold
  }
  if (saved['agyNotifyLow'] !== undefined) state.agyQuota.notifyLow = saved['agyNotifyLow'] === '1'
  if (saved['agyNotifyReset'] !== undefined) {
    state.agyQuota.notifyReset = saved['agyNotifyReset'] === '1'
  }
  if (saved['agyNotifyUrgent'] !== undefined) {
    state.agyQuota.notifyUrgent = saved['agyNotifyUrgent'] === '1'
  }

  // 加载本地 HTTP 联动接口配置
  if (saved['localBridgeEnabled'] !== undefined) {
    state.localBridge.enabled = saved['localBridgeEnabled'] === '1'
  }
  const bridgePort = Number(saved['localBridgePort'])
  if (Number.isInteger(bridgePort) && bridgePort >= 1024 && bridgePort <= 65535) {
    state.localBridge.port = bridgePort
  }
  const savedBridgeToken = decryptSecret(saved['localBridgeToken'])
  if (savedBridgeToken && savedBridgeToken.trim().length >= 16) {
    state.localBridge.token = savedBridgeToken.trim()
  } else if (state.localBridge.enabled) {
    const generated = randomBytes(24).toString('hex')
    state.localBridge.token = generated
    db.setSetting('localBridgeToken', encryptSecret(generated))
  }

  // 加载全天计划与兜底提醒配置
  const allDayInterval = Number(saved['allDayReminderIntervalHours'])
  if (allDayInterval === 0 || allDayInterval === 2 || allDayInterval === 3 || allDayInterval === 4) {
    state.allDayReminderIntervalHours = allDayInterval
  }
  if (saved['allDayEvePreviewEnabled'] !== undefined) {
    state.allDayEvePreviewEnabled = saved['allDayEvePreviewEnabled'] === '1'
  }

  // 加载手机端云同步配置（未显式设置 mode 且已有 server token 时自动兼容为 server）
  if (saved['cloudSyncEnabled'] !== undefined) {
    state.cloudSync.enabled = saved['cloudSyncEnabled'] === '1'
  }
  if (saved['cloudSyncUrl']) {
    const normalized = normalizeSyncServerUrl(saved['cloudSyncUrl'])
    if (normalized) state.cloudSync.serverUrl = normalized
  }
  if (saved['cloudSyncToken']) {
    state.cloudSync.token = decryptSecret(saved['cloudSyncToken']).trim()
  }
  if (saved['cloudSyncWebdavUrl']) {
    const normalizedDav = normalizeSyncServerUrl(saved['cloudSyncWebdavUrl'])
    if (normalizedDav) state.cloudSync.webdavUrl = normalizedDav
  }
  if (saved['cloudSyncWebdavUsername']) {
    state.cloudSync.webdavUsername = saved['cloudSyncWebdavUsername'].trim()
  }
  if (saved['cloudSyncWebdavPassword']) {
    state.cloudSync.webdavPassword = decryptSecret(saved['cloudSyncWebdavPassword'])
  }
  if (saved['cloudSyncMode'] === 'server' || saved['cloudSyncMode'] === 'webdav') {
    state.cloudSync.mode = saved['cloudSyncMode']
  } else if (state.cloudSync.token && !state.cloudSync.webdavUrl) {
    state.cloudSync.mode = 'server'
  } else {
    state.cloudSync.mode = 'webdav'
  }
  if (saved['cloudSyncDeviceId'] && saved['cloudSyncDeviceId'].trim()) {
    state.cloudSync.deviceId = saved['cloudSyncDeviceId'].trim()
  } else {
    const deviceId = `pc-${randomBytes(8).toString('hex')}`
    state.cloudSync.deviceId = deviceId
    db.setSetting('cloudSyncDeviceId', deviceId)
  }
  const lastSync = Number(saved['cloudSyncLastPushAt'])
  if (Number.isFinite(lastSync) && lastSync > 0) {
    state.cloudSync.lastSyncAt = lastSync
  }
}

function isCloudSyncReady(): boolean {
  if (!state.cloudSync.enabled) return false
  if (state.cloudSync.mode === 'server') {
    return Boolean(state.cloudSync.serverUrl && state.cloudSync.token.length >= 16)
  }
  return Boolean(
    state.cloudSync.webdavUrl &&
      state.cloudSync.webdavUsername &&
      state.cloudSync.webdavPassword
  )
}

function scheduleCloudSync(delayMs = 1500): void {
  if (!isCloudSyncReady()) return
  if (cloudSyncDebounceTimer) clearTimeout(cloudSyncDebounceTimer)
  cloudSyncDebounceTimer = setTimeout(() => {
    cloudSyncDebounceTimer = null
    void runCloudSyncNow(false)
  }, delayMs)
}

async function runCloudSyncNow(showFeedback = false): Promise<void> {
  if (!db || !dataPaths || !state.cloudSync.enabled) return
  if (!cloudSync) {
    cloudSync = new ReminNoteCloudSync({
      db,
      attachmentsDir: dataPaths.attachmentsDir
    })
  }
  if (cloudSync.isSyncing()) return

  state.cloudSync.syncing = true
  broadcast()
  const res = await cloudSync.syncNow({
    enabled: state.cloudSync.enabled,
    mode: state.cloudSync.mode,
    serverUrl: state.cloudSync.serverUrl,
    token: state.cloudSync.token,
    webdavUrl: state.cloudSync.webdavUrl,
    webdavUsername: state.cloudSync.webdavUsername,
    webdavPassword: state.cloudSync.webdavPassword,
    deviceId: state.cloudSync.deviceId
  })
  state.cloudSync.syncing = false
  state.cloudSync.lastError = res.ok ? null : res.error
  if (res.ok && res.serverTime) {
    state.cloudSync.lastSyncAt = res.serverTime
  }

  if (res.ok && (res.changedSettings || res.changedTasks || res.changedNotes || res.changedAnime)) {
    suppressNextCloudSyncSchedule = true
    try {
      if (res.changedSettings) loadSettingsFromDb()
      syncStateFromDb()
    } finally {
      suppressNextCloudSyncSchedule = false
    }
    if (res.changedTasks || res.changedSettings) {
      ensureDesktopRollingRepeats(true)
    }
    if (res.changedTasks || res.changedAnime || res.changedSettings) {
      scheduler?.onSystemResume()
    }
  }
  broadcast()
  if (showFeedback) {
    showToast(res.ok ? '云同步已完成' : `云同步失败：${res.error ?? '未知错误'}`)
  }
}

function syncCloudSyncTimer(): void {
  if (cloudSyncPollTimer) {
    clearInterval(cloudSyncPollTimer)
    cloudSyncPollTimer = null
  }
  if (state.cloudSync.enabled) {
    cloudSyncPollTimer = setInterval(() => {
      void runCloudSyncNow(false)
    }, 3 * 60_000)
  }
}

function generateLocalBridgeToken(): string {
  return randomBytes(24).toString('hex')
}

function ensureDesktopRollingRepeats(syncAfter = true): boolean {
  if (!db) return false
  const spawned = db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
  if (spawned.length === 0) return false
  syncAndBroadcast()
  if (syncAfter) scheduleCloudSync()
  return true
}

function performToggleTask(id: string): boolean {
  if (!db) return false
  const res = db.toggleTask(id)
  if (!res) return false
  if (res.task.repeatRule !== 'none' && res.task.status === 'done') {
    db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
  }
  syncStateFromDb()
  if (res.task.status === 'done') {
    state.alerts = state.alerts.filter((a) => a.taskId !== id)
    state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== id)
    cleanupAfterAlertResolved()
    rewardPetForAction(1, 4, 'taskDone', '白米饭 +1')
    showToast(
      res.spawnedTask
        ? `已完成「${res.task.title}」，已自动滚动到 ${res.spawnedTask.workDate}`
        : `已完成「${res.task.title}」`,
      {
        kind: 'uncomplete-task',
        id: res.task.id,
        spawnedTaskId: res.spawnedTask?.id ?? null
      }
    )
  } else {
    broadcast()
  }
  return true
}

function performWatchAnime(id: string): boolean {
  if (!db) return false
  const updated = db.incrementAnimeWatched(id)
  if (!updated) return false
  syncStateFromDb()
  rewardPetForAction(2, 6, 'animeWatch', '白米饭 +2')
  showToast(`《${updated.title}》进度已更新至 ${updated.watchedEp}/${updated.totalEp}`)

  if (updated.bgmSubjectId && bangumiToken) {
    const subjectId = updated.bgmSubjectId
    const epSort = updated.watchedEp
    void markEpisodeWatchedOnBangumi(subjectId, epSort, bangumiToken)
      .then((ok) => {
        if (ok) showToast(`《${updated.title}》第 ${epSort} 集已同步到 Bangumi`)
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        showToast(`本地已更新，Bangumi 同步失败：${msg}`)
      })
  }
  return true
}

async function performOpenKazumiByAnimeId(id: string): Promise<boolean> {
  const item = state.anime.find((a) => a.id === id)
  if (!item) return false
  await openKazumi(item.title, item.bgmSubjectId)
  return true
}

function performCreateNote(content: string): boolean {
  if (!db) return false
  const clean = content.trim()
  if (!clean) return false
  const parsed = parseCaptureInput(clean, new Date(), state.dayBoundaryHour)
  db.createNote({
    content: clean,
    url: parsed.url,
    imagePath: null
  })
  syncStateFromDb()
  rewardPetForAction(1, 3, 'noteSaved', '零食 +1')
  showToast('已接住一条拾光闪念')
  broadcast()
  return true
}

function performPetInteract(zone: 'head' | 'body'): boolean {
  if (!db) return false
  state.petProfile = db.recordPetInteraction(1)
  if (zone === 'head') {
    emitPetFx('heart', '好感 +1')
    speakFromBucket('tapHead', 'reaction', 'pet_head', 3400)
  } else {
    emitPetFx('spark', '戳~')
    speakFromBucket('pokeBody', 'reaction', 'poke_body', 3400)
  }
  broadcast()
  return true
}

function performPetFeed(): boolean {
  if (!db) return false
  const res = db.consumePetSnackAndFeed()
  state.petProfile = res.profile
  if (res.fed) {
    emitPetFx('snack', '好感 +6')
    speakFromBucket('feed', 'reaction', 'eat', 3600)
  } else if (state.widgetMode === 'pet') {
    if (activePopup === 'menu') {
      emitPetFx('spark', '暂无零食')
    } else {
      speakFromBucket('feedEmpty', 'reaction', undefined, 3600)
    }
  } else {
    showToast('零食已用完，完成待办、记闪念或追番 +1 即可获得')
  }
  refreshTrayMenu()
  broadcast()
  return res.fed
}

function buildLocalBridgeSnapshot(): Record<string, unknown> {
  syncStateFromDb()
  const airing = selectTodayAiringAnime(state.anime, state.todayWorkDate, state.dayBoundaryHour)
  const backlog = selectActiveBacklogAnime(state.anime)
  const activeSkin = getCurrentPetSkin()

  const serializeAnime = (a: (typeof state.anime)[number]) => ({
    id: a.id,
    bgmSubjectId: a.bgmSubjectId,
    title: a.title,
    mode: a.mode,
    weekday: a.weekday,
    airTime: a.airTime,
    subOffsetMin: a.subOffsetMin,
    readyHint: computeSubReadySlot(a.weekday, a.airTime, a.subOffsetMin).displayHint,
    watchedEp: a.watchedEp,
    currentEp: a.currentEp,
    totalEp: a.totalEp,
    pinned: a.pinned,
    hasPoster: Boolean(a.posterUrl)
  })

  return {
    ok: true,
    todayWorkDate: state.todayWorkDate,
    dayBoundaryHour: state.dayBoundaryHour,
    updatedAt: Date.now(),
    tasks: {
      overdue: state.overdueTasks.map((t) => ({
        id: t.id,
        title: t.title,
        kind: t.kind,
        workDate: t.workDate,
        startTime: t.startTime,
        endTime: t.endTime,
        urgent: t.urgent,
        status: t.status
      })),
      today: state.todayTasks.map((t) => ({
        id: t.id,
        title: t.title,
        kind: t.kind,
        workDate: t.workDate,
        startTime: t.startTime,
        endTime: t.endTime,
        urgent: t.urgent,
        status: t.status
      })),
      upcoming: state.upcomingTasks.slice(0, 12).map((t) => ({
        id: t.id,
        title: t.title,
        kind: t.kind,
        workDate: t.workDate,
        startTime: t.startTime,
        endTime: t.endTime,
        urgent: t.urgent,
        status: t.status
      }))
    },
    anime: {
      todayAiring: airing.map(serializeAnime),
      backlog: backlog.map(serializeAnime)
    },
    notes: state.notes.slice(0, 20).map((n) => ({
      id: n.id,
      content: n.content,
      url: n.url,
      hasImage: Boolean(n.imagePath),
      createdAt: n.createdAt
    })),
    agyQuota: {
      enabled: state.agyQuota.enabled,
      antigravityRunning: state.agyQuota.antigravityRunning,
      loading: state.agyQuota.loading,
      updatedAt: state.agyQuota.updatedAt,
      lowThresholdPct: state.agyQuota.lowThresholdPct,
      lastError: state.agyQuota.lastError,
      buckets: state.agyQuota.buckets
    },
    pet: {
      widgetMode: state.widgetMode,
      skinId: activeSkin?.summary.id ?? state.petSkinId,
      skinName: activeSkin?.summary.name ?? state.petSkinId,
      subtitle: activeSkin?.summary.subtitle ?? '',
      snacks: state.petProfile.snacks,
      totalFed: state.petProfile.totalFed,
      totalPets: state.petProfile.totalPets,
      affectionXp: state.petProfile.affectionXp,
      affectionLevel: state.petProfile.affectionLevel,
      companionDays: state.petProfile.companionDays
    }
  }
}

async function getPosterBinaryForBridge(animeId: string): Promise<LocalBridgeBinary | null> {
  if (!dataPaths) return null
  const item = state.anime.find((a) => a.id === animeId)
  if (!item?.posterUrl) return null
  const cached = await getOrFetchPoster(dataPaths.postersDir, item.posterUrl, (u, init) =>
    net.fetch(u instanceof URL ? u.href : u, init)
  )
  if (!cached) return null
  try {
    const data = await readFile(cached.filePath)
    return { data, contentType: cached.mime, cacheControl: 'private, max-age=86400' }
  } catch {
    return null
  }
}

async function getPetAvatarBinaryForBridge(): Promise<LocalBridgeBinary | null> {
  const skin = getCurrentPetSkin()
  if (!skin) return null
  const relFile = skin.manifest.avatar || skin.manifest.states.idle?.file
  if (!relFile) return null
  const filePath = resolveSafeSkinFilePath(skin.skinDir, relFile)
  if (!filePath || !existsSync(filePath)) return null
  try {
    const data = await readFile(filePath)
    const ext = extname(filePath).toLowerCase()
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : 'application/octet-stream'
    return { data, contentType: mime, cacheControl: 'private, max-age=300' }
  } catch {
    return null
  }
}

async function syncLocalBridgeState(): Promise<void> {
  if (!localBridge) {
    localBridge = new ReminNoteLocalBridge({
      getSnapshot: () => buildLocalBridgeSnapshot(),
      getPoster: (animeId) => getPosterBinaryForBridge(animeId),
      getPetAvatar: () => getPetAvatarBinaryForBridge(),
      toggleTask: async (id) => performToggleTask(id),
      watchAnime: async (id) => performWatchAnime(id),
      openKazumiByAnimeId: (id) => performOpenKazumiByAnimeId(id),
      createNote: async (content) => performCreateNote(content),
      refreshAgy: async () => refreshAgyQuota('manual'),
      interactPet: async (zone) => performPetInteract(zone),
      feedPet: async () => performPetFeed()
    })
  }
  const status = await localBridge.restart(
    state.localBridge.enabled,
    state.localBridge.port,
    state.localBridge.token
  )
  state.localBridge.running = status.running
  state.localBridge.port = status.port
  state.localBridge.error = status.error
  broadcast()
}

function refreshWindowsTransparency(): void {
  void queryWindowsTransparencyEnabled().then((enabled) => {
    if (state.windowsTransparencyEnabled !== enabled) {
      state.windowsTransparencyEnabled = enabled
      broadcast()
    }
  })
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => {
    syncStateFromDb()
    refreshWindowsTransparency()
    return state
  })

  ipcMain.handle('skin:set', (_e, skin: SkinId) => {
    state.skin = skin
    db?.setSetting('skin', skin)
    syncNativeTheme(skin)
    if (windows) {
      state.materialError = reapplyAllGlassMaterials(windows, state.material)
    }
    broadcast()
  })

  ipcMain.handle('material:set', (_e, material: GlassMaterial) => {
    state.material = material
    db?.setSetting('material', material)
    if (windows) {
      state.materialError = reapplyAllGlassMaterials(windows, material)
    }
    showToast(state.materialError ? `材质降级：${state.materialError}` : `原生材质已切换为 ${material}`)
    refreshWindowsTransparency()
    broadcast()
  })

  ipcMain.handle('opacity:set', (_e, opacity: number) => {
    state.opacity = Math.max(30, Math.min(75, Math.round(opacity)))
    db?.setSetting('opacity', String(state.opacity))
    broadcast()
  })

  ipcMain.handle('boundary:set', (_e, hour: number) => {
    const next = Math.max(0, Math.min(6, Math.round(hour)))
    state.dayBoundaryHour = next
    db?.setSetting('dayBoundaryHour', String(next))
    syncStateFromDb()
    showToast(`换日时间已设为 ${String(next).padStart(2, '0')}:00`)
  })

  ipcMain.handle('quiet:set', (_e, payload: { enabled: boolean; start: string; end: string }) => {
    state.quietEnabled = Boolean(payload.enabled)
    if (/^\d{2}:\d{2}$/.test(payload.start)) state.quietStart = payload.start
    if (/^\d{2}:\d{2}$/.test(payload.end)) state.quietEnd = payload.end
    db?.setSetting('quietEnabled', state.quietEnabled ? '1' : '0')
    db?.setSetting('quietStart', state.quietStart)
    db?.setSetting('quietEnd', state.quietEnd)
    const wasQuiet = state.inQuietHours
    state.inQuietHours = isWithinQuietHours(
      new Date(),
      state.quietEnabled,
      state.quietStart,
      state.quietEnd
    )
    if (wasQuiet && !state.inQuietHours && state.deferredAlerts.length > 0) {
      void flushDeferredAlerts('免打扰已结束')
    } else {
      showToast(
        state.quietEnabled
          ? `免打扰已开启：${state.quietStart}–${state.quietEnd}`
          : '已关闭免打扰时段'
      )
    }
  })

  ipcMain.handle('mute:toggle', () => {
    state.muted = !state.muted
    db?.setSetting('muted', state.muted ? '1' : '0')
    showToast(state.muted ? '已静音提醒音效' : '已开启柔和双音提示')
  })

  ipcMain.handle('side:set', (_e, open: boolean) => setSideOpen(open))
  ipcMain.handle('main:open', (_e, page?: string) => openMain(page))
  ipcMain.handle('main:minimize', () => windows?.main.minimize())
  ipcMain.handle('main:toggle-maximize', () => {
    const win = windows?.main
    if (!win || win.isDestroyed()) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.handle('main:hide', () => windows?.main.hide())

  ipcMain.handle('capture:hide', (_e, draft?: string) => {
    if (typeof draft === 'string') state.captureDraft = draft
    windows?.capture.hide()
    broadcast()
  })
  ipcMain.handle('capture:toggle', () => toggleCapture())
  ipcMain.handle('capture:draft', (_e, draft: string) => {
    state.captureDraft = draft
  })

  ipcMain.handle('capture:paste-image', (): CaptureImageDraft | null => {
    if (!dataPaths) return null
    const img = clipboard.readImage()
    if (img.isEmpty()) return null
    const fileName = saveAttachmentPng(dataPaths.attachmentsDir, img.toPNG())
    const draft: CaptureImageDraft = { fileName, url: toAssetUrl(fileName) }
    state.captureDraftImage = draft
    broadcast()
    return draft
  })

  ipcMain.handle('capture:clear-image', () => {
    state.captureDraftImage = null
    broadcast()
  })

  ipcMain.handle('attachment:paste-clipboard', (): CaptureImageDraft | null => {
    if (!dataPaths) return null
    const img = clipboard.readImage()
    if (img.isEmpty()) return null
    const fileName = saveAttachmentPng(dataPaths.attachmentsDir, img.toPNG())
    return { fileName, url: toAssetUrl(fileName) }
  })

  ipcMain.handle('attachment:pick-image', async (): Promise<CaptureImageDraft | null> => {
    if (!dataPaths) return null
    const win = windows?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择图片',
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    try {
      const fileName = saveAttachmentFromFile(dataPaths.attachmentsDir, result.filePaths[0])
      return { fileName, url: toAssetUrl(fileName) }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      showToast(`添加图片失败：${msg}`)
      return null
    }
  })

  ipcMain.handle(
    'capture:submit',
    (
      _e,
      payload: { text: string; mode: 'task' | 'spark'; imageFileName?: string | null; urgent?: boolean }
    ) => {
      if (!db) return
      const clean = payload.text.trim()
      const imgFile = payload.imageFileName ?? state.captureDraftImage?.fileName ?? null
      if (!clean && !imgFile) return

      const parsed = parseCaptureInput(clean, new Date(), state.dayBoundaryHour)
      const isUrgent = Boolean(payload.urgent || parsed.urgent)
      if (payload.mode === 'task' && (clean || imgFile)) {
        const title = clean ? parsed.title : '（图片计划）'
        db.createTask({
          title,
          kind: parsed.kind,
          workDate: parsed.workDate,
          startTime: parsed.startTime,
          endTime: parsed.endTime,
          repeatRule: parsed.repeatRule,
          urgent: isUrgent,
          imagePath: imgFile
        })
        if (parsed.repeatRule !== 'none') {
          db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
        }
        syncStateFromDb()
        showToast(
          isUrgent
            ? `已加入紧急计划：${title}`
            : imgFile
              ? `已加入带图计划：${title}`
              : `已加入计划：${title}`
        )
      } else {
        db.createNote({
          content: clean || '（截图闪念）',
          url: parsed.url,
          imagePath: imgFile
        })
        syncStateFromDb()
        rewardPetForAction(1, 3, 'noteSaved', '零食 +1')
        showToast(imgFile ? '已接住带截图的拾光闪念' : '已接住一条拾光闪念')
      }

      state.captureDraft = ''
      state.captureDraftImage = null
      windows?.capture.hide()
      broadcast()
    }
  )

  ipcMain.on('bubble:ignore-mouse', (_e, ignore: boolean) => {
    applyBubbleIgnoreMouse(ignore)
  })

  ipcMain.on('bubble:hover-change', (_e, source: 'orb' | 'card', hovered: boolean) => {
    if (source === 'orb') orbHovered = hovered
    else cardHovered = hovered

    if (hovered) {
      if (bubbleDragging || petDragging || activePopup === 'menu') return
      if (bubbleCardHideTimer) {
        clearTimeout(bubbleCardHideTimer)
        bubbleCardHideTimer = null
      }
      if (
        source === 'orb' &&
        !state.sideOpen &&
        windows &&
        !windows.bubbleCard.isDestroyed() &&
        !windows.bubbleCard.isVisible()
      ) {
        if (bubbleCardOpenTimer) clearTimeout(bubbleCardOpenTimer)
        bubbleCardOpenTimer = setTimeout(() => {
          bubbleCardOpenTimer = null
          if (
            orbHovered &&
            !bubbleDragging &&
            !state.sideOpen &&
            windows &&
            !windows.bubbleCard.isDestroyed()
          ) {
            hidePetSpeechImmediate()
            const anchor = getActiveAnchor()
            positionBubbleCard(windows.bubbleCard, anchor.win, anchor.dock, anchor.size, anchor.pad)
            windows.bubbleCard.showInactive()
            refreshWindowMaterialNow(windows.bubbleCard, state.material, true)
            windows.bubbleCard.webContents.invalidate()
            activePopup = 'card'
            state.bubbleExpanded = true
            broadcast()
          }
        }, BUBBLE_OPEN_DELAY_MS)
      }
      return
    }

    if (source === 'orb' && bubbleCardOpenTimer) {
      clearTimeout(bubbleCardOpenTimer)
      bubbleCardOpenTimer = null
    }
    if (!orbHovered && !cardHovered && !petHovered) {
      if (bubbleCardHideTimer) clearTimeout(bubbleCardHideTimer)
      bubbleCardHideTimer = setTimeout(() => {
        bubbleCardHideTimer = null
        // 悬浮球模式下存在未处理的紧急提醒时，鼠标划走不自动隐藏提醒卡片
        if (state.widgetMode === 'bubble' && hasActiveUrgentAlert()) return
        if (!orbHovered && !cardHovered && !petHovered && windows && !windows.bubbleCard.isDestroyed()) {
          windows.bubbleCard.hide()
          if (activePopup === 'card') activePopup = 'none'
          state.bubbleExpanded = false
          syncPetTimers()
          broadcast()
        }
      }, BUBBLE_HIDE_DELAY_MS)
    }
  })

  ipcMain.on('bubble:drag-start', () => {
    if (!windows || windows.bubble.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const [wx, wy] = windows.bubble.getPosition()
    bubbleDragging = true
    bubbleDragMoved = false
    bubbleDragStartCursorX = cur.x
    bubbleDragStartCursorY = cur.y
    bubbleDragStartWinX = wx
    bubbleDragStartWinY = wy
    applyBubbleIgnoreMouse(false)
  })

  ipcMain.on('bubble:drag-move', () => {
    if (!bubbleDragging || !windows || windows.bubble.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const dx = cur.x - bubbleDragStartCursorX
    const dy = cur.y - bubbleDragStartCursorY
    if (!bubbleDragMoved && Math.hypot(dx, dy) < 5) return
    if (!bubbleDragMoved) {
      bubbleDragMoved = true
      state.bubbleDragging = true
      hideBubbleCardImmediate()
      broadcast()
    }
    const dragBounds = getVirtualDragBounds(cur)
    const next = clampBubbleRect(
      bubbleDragStartWinX + dx,
      bubbleDragStartWinY + dy,
      BUBBLE_WIN_SIZE,
      BUBBLE_WIN_SIZE,
      dragBounds
    )
    setBubbleBounds(windows.bubble, next.x, next.y)
  })

  ipcMain.on('bubble:drag-end', () => {
    if (!bubbleDragging) return
    bubbleDragging = false
    state.bubbleDragging = false
    if (bubbleDragMoved && windows && !windows.bubble.isDestroyed()) {
      const [curX, curY] = windows.bubble.getPosition()
      const snapped = snapBubbleToDisplay(curX, curY)
      setBubbleBounds(windows.bubble, snapped.x, snapped.y)
      savedBubblePos = snapped
      state.bubbleDock = snapped.dock
      db?.setSetting('bubblePos', JSON.stringify(snapped))
    }
    bubbleDragMoved = false
    broadcast()
  })

  ipcMain.handle(
    'allday:set-config',
    (
      _e,
      payload: { intervalHours?: AllDayReminderInterval; evePreviewEnabled?: boolean }
    ) => {
      if (
        payload.intervalHours === 0 ||
        payload.intervalHours === 2 ||
        payload.intervalHours === 3 ||
        payload.intervalHours === 4
      ) {
        state.allDayReminderIntervalHours = payload.intervalHours
        db?.setSetting('allDayReminderIntervalHours', String(payload.intervalHours))
      }
      if (typeof payload.evePreviewEnabled === 'boolean') {
        state.allDayEvePreviewEnabled = payload.evePreviewEnabled
        db?.setSetting('allDayEvePreviewEnabled', payload.evePreviewEnabled ? '1' : '0')
      }
      showToast(
        state.allDayReminderIntervalHours > 0
          ? `全天计划提醒：每 ${state.allDayReminderIntervalHours} 小时复提醒`
          : '已关闭普通全天计划周期提醒（紧急全天仍每 3 小时兜底）'
      )
      broadcast()
    }
  )

  ipcMain.handle('alert:trigger', (_e, kind: 'anime' | 'task', delaySec?: number) =>
    scheduleAlert(kind, delaySec ?? 0)
  )

  ipcMain.handle(
    'alert:resolve',
    (_e, id: string, action: 'primary' | 'snooze' | 'dismiss' | 'mute-today', snoozeMin = 15) => {
      const idx = state.alerts.findIndex((a) => a.id === id)
      if (idx === -1) return
      const [item] = state.alerts.splice(idx, 1)
      if (state.petSpeech?.kind === 'alert' && state.petSpeech.alertId === item.id) {
        hidePetSpeechImmediate()
        state.petPose = computeRestingPetPose()
        syncPetTimers()
      }

      if (action === 'dismiss') {
        cleanupAfterAlertResolved()
        broadcast()
        return
      }
      if (action === 'mute-today') {
        muteAllDayAlertToday(item)
        cleanupAfterAlertResolved()
        broadcast()
        return
      }
      if (action === 'primary' && item.isSummary) {
        openMain('schedule')
        cleanupAfterAlertResolved()
        broadcast()
        return
      }
      if (action === 'primary' && item.kind === 'quota') {
        openMain('settings')
        cleanupAfterAlertResolved()
        broadcast()
        return
      }
      if (action === 'primary' && item.kind === 'anime') {
        const bgmSubjectId = item.animeId && db ? db.getAnimeById(item.animeId)?.bgmSubjectId : null
        void openKazumi(item.title, bgmSubjectId)
      } else if (action === 'primary' && item.taskId && db) {
        const res = db.toggleTask(item.taskId)
        syncStateFromDb()
        if (res?.task.status === 'done') {
          showToast(
            res.spawnedTask
              ? `已完成「${res.task.title}」，已生成下期任务`
              : `已完成「${res.task.title}」`,
            {
              kind: 'uncomplete-task',
              id: res.task.id,
              spawnedTaskId: res.spawnedTask?.id ?? null
            }
          )
        }
      } else if (action === 'primary') {
        showToast(`已完成「${item.title}」`)
      } else {
        const minutes = Math.max(1, Math.min(240, Math.round(snoozeMin)))
        if (item.animeId && db) {
          db.snoozeReminder('anime', item.animeId, Date.now() + minutes * 60_000)
        } else if (item.taskId && db) {
          db.snoozeReminder('task', item.taskId, Date.now() + minutes * 60_000)
        }
        showToast(minutes >= 60 ? `已推迟 ${Math.round(minutes / 60)} 小时后再提醒` : `已推迟 ${minutes} 分钟后再提醒`)
      }
      cleanupAfterAlertResolved()
      broadcast()
    }
  )

  ipcMain.handle('alert:clear', () => {
    state.alerts = []
    state.deferredAlerts = []
    cleanupAfterAlertResolved()
    showToast('已恢复静息半藏气泡')
  })

  ipcMain.handle('task:list-by-date', (_e, workDate: string) => {
    if (!db || typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return []
    return db.listTasksForDate(workDate)
  })

  ipcMain.handle(
    'task:create-text',
    (
      _e,
      text: string,
      defaultWorkDate?: string,
      urgent?: boolean,
      imagePath?: string | null
    ) => {
      if (!db) return
      const clean = text.trim()
      const rawImg = typeof imagePath === 'string' && imagePath.trim() ? imagePath.trim() : null
      const imgFile = rawImg && /^[a-zA-Z0-9._-]{1,128}$/.test(rawImg) && !rawImg.includes('..') ? rawImg : null
      if (!clean && !imgFile) return
      const safeDefault =
        typeof defaultWorkDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(defaultWorkDate)
          ? defaultWorkDate
          : undefined
      const parsed = parseCaptureInput(clean, new Date(), state.dayBoundaryHour, safeDefault)
      const isUrgent = Boolean(urgent || parsed.urgent)
      const title = clean ? parsed.title : '（图片计划）'
      db.createTask({
        title,
        kind: parsed.kind,
        workDate: parsed.workDate,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        repeatRule: parsed.repeatRule,
        urgent: isUrgent,
        imagePath: imgFile
      })
      if (parsed.repeatRule !== 'none') {
        db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
      }
      syncStateFromDb()
      const suffix =
        parsed.workDate !== state.todayWorkDate
          ? `（${formatShortWorkDate(parsed.workDate, state.todayWorkDate)}）`
          : ''
      showToast(
        isUrgent
          ? `已添加紧急提醒：${title}${suffix}`
          : imgFile
            ? `已添加带图计划：${title}${suffix}`
            : `已添加：${title}${suffix}`
      )
    }
  )

  ipcMain.handle('task:update', (_e, input: UpdateTaskInput) => {
    if (!db || !input || typeof input.id !== 'string') return null
    const existing = db.getTaskById(input.id)
    if (!existing) return null
    if (typeof input.workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.workDate)) {
      showToast('日期格式无效')
      return null
    }
    const imgFile =
      typeof input.imagePath === 'string' && input.imagePath.trim()
        ? basename(input.imagePath.trim())
        : null
    const cleanTitle = typeof input.title === 'string' ? input.title.trim() : ''
    if (!cleanTitle && !imgFile) {
      showToast('标题和图片不能同时为空')
      return null
    }
    const kind =
      input.kind === 'time' || input.kind === 'range' || input.kind === 'anytime'
        ? input.kind
        : 'anytime'
    const timeRegex = /^\d{2}:\d{2}$/
    const startTime =
      kind === 'anytime'
        ? null
        : typeof input.startTime === 'string' && timeRegex.test(input.startTime)
          ? input.startTime
          : existing.startTime ?? '09:00'
    const endTime =
      kind !== 'range'
        ? null
        : typeof input.endTime === 'string' && timeRegex.test(input.endTime)
          ? input.endTime
          : existing.endTime ?? startTime
    const repeatRule =
      input.repeatRule === 'daily' ||
      input.repeatRule === 'weekday' ||
      input.repeatRule === 'weekly' ||
      input.repeatRule === 'none'
        ? input.repeatRule
        : 'none'
    const normalizedTitle = cleanTitle || '（图片计划）'

    const scheduleChanged =
      existing.workDate !== input.workDate ||
      existing.kind !== kind ||
      existing.startTime !== startTime ||
      existing.endTime !== endTime

    const updated = db.updateTask({
      id: input.id,
      title: normalizedTitle,
      kind,
      workDate: input.workDate,
      startTime,
      endTime,
      repeatRule,
      urgent: Boolean(input.urgent),
      imagePath: imgFile
    })
    if (!updated) return null
    if (repeatRule !== 'none') {
      db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
    }
    if (scheduleChanged) {
      state.alerts = state.alerts.filter((a) => a.taskId !== input.id)
      state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== input.id)
      cleanupAfterAlertResolved()
    }
    syncStateFromDb()
    showToast('已更新计划')
    return updated
  })

  ipcMain.handle('task:toggle-urgent', (_e, id: string) => {
    if (!db) return
    const updated = db.toggleTaskUrgent(id)
    if (!updated) return
    syncStateFromDb()
    showToast(
      updated.urgent
        ? `已设为紧急提醒（穿透免打扰、全屏与静音）：${updated.title}`
        : `已取消紧急提醒：${updated.title}`
    )
  })

  ipcMain.handle('task:toggle', (_e, id: string) => {
    performToggleTask(id)
  })

  ipcMain.handle('task:delete', (_e, id: string) => {
    if (!db) return
    const existing = db.getTaskById(id)
    if (!existing) return
    if (db.softDeleteTask(id)) {
      state.alerts = state.alerts.filter((a) => a.taskId !== id)
      state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== id)
      cleanupAfterAlertResolved()
      syncStateFromDb()
      showToast(`已移除「${existing.title}」`, { kind: 'restore-task', id })
    }
  })

  ipcMain.handle('task:defer', (_e, id: string) => {
    if (!db) return
    const existing = db.getTaskById(id)
    if (!existing) return
    if (db.deferTaskToDate(id, state.todayWorkDate)) {
      syncStateFromDb()
      showToast('已顺延到今天', {
        kind: 'restore-overdue',
        entries: [{ id, prevWorkDate: existing.workDate }]
      })
    }
  })

  ipcMain.handle('task:defer-overdue', () => {
    if (!db) return
    const { count, entries } = db.deferAllOverdueToDate(state.todayWorkDate)
    syncStateFromDb()
    if (count > 0) {
      showToast(`已将 ${count} 条昨日未完顺延到今天`, { kind: 'restore-overdue', entries })
    } else {
      showToast('没有待顺延事项')
    }
  })

  ipcMain.handle('note:promote', (_e, id: string) => {
    if (!db) return
    const note = db.getNoteById(id)
    if (!note) return
    const parsed = parseCaptureInput(note.content, new Date(), state.dayBoundaryHour)
    const task = db.createTask({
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
    db.markNotePromoted(note.id, task.id)
    syncStateFromDb()
    showToast(`闪念已转为计划：${task.title}`, {
      kind: 'unpromote-note',
      noteId: note.id,
      taskId: task.id
    })
  })

  ipcMain.handle('note:archive', (_e, id: string) => {
    if (!db || !dataPaths) return
    const note = db.getNoteById(id)
    if (!note) return
    const mdFileName = exportNoteToMarkdown(note, dataPaths)
    db.markNoteArchived(note.id, mdFileName)
    syncStateFromDb()
    showToast(`已归档 Markdown：${mdFileName}`)
  })

  ipcMain.handle('note:dismiss', (_e, id: string) => {
    if (!db) return
    if (db.dismissNote(id)) {
      syncStateFromDb()
      showToast('已划掉这条闪念', { kind: 'restore-note', id })
    }
  })

  ipcMain.handle('toast:undo', () => {
    const action = state.toast?.undoAction
    if (!db || !action) return
    if (action.kind === 'restore-task') {
      db.restoreTask(action.id)
    } else if (action.kind === 'restore-note') {
      db.restoreNote(action.id)
    } else if (action.kind === 'uncomplete-task') {
      db.uncompleteTask(action.id, action.spawnedTaskId)
    } else if (action.kind === 'restore-overdue') {
      db.restoreTaskWorkDates(action.entries)
    } else if (action.kind === 'unpromote-note') {
      db.unpromoteNote(action.noteId, action.taskId)
    } else if (action.kind === 'restore-anime') {
      db.restoreAnime(action.item)
    }
    if (toastClearTimer) clearTimeout(toastClearTimer)
    state.toast = null
    syncStateFromDb()
    showToast('已撤销刚才的操作')
  })

  ipcMain.handle('anime:watch', (_e, id: string) => {
    performWatchAnime(id)
  })

  ipcMain.handle('bangumi:search', async (_e, keyword: string) => {
    try {
      const [results, schedMap] = await Promise.all([
        searchSubjects(keyword, bangumiToken),
        loadScheduleMap()
      ])
      return enrichCandidatesWithSchedule(results, schedMap)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      showToast(`Bangumi 搜索失败：${msg}（请检查代理或在设置→Bangumi 配置反代）`)
      return []
    }
  })

  ipcMain.handle('bangumi:calendar', async () => {
    try {
      const [map, schedMap] = await Promise.all([getCalendarMap(false), loadScheduleMap()])
      if (calendarCache && calendarCache.list.length > 0) {
        const enrichedCached = enrichCandidatesWithSchedule(calendarCache.list, schedMap)
        calendarCache = {
          fetchedAt: calendarCache.fetchedAt,
          list: enrichedCached,
          map: new Map(enrichedCached.map((c) => [c.subjectId, c]))
        }
        return enrichedCached
      }
      const list = await fetchCalendar(bangumiToken)
      const enriched = enrichCandidatesWithSchedule(
        list.map((c) => ({ ...c, mode: 'airing' as const })),
        schedMap
      )
      calendarCache = {
        fetchedAt: Date.now(),
        list: enriched,
        map: map.size > 0 ? map : new Map(enriched.map((c) => [c.subjectId, c]))
      }
      return enriched
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      showToast(`拉取本季新番失败：${msg}（请检查代理或在设置→Bangumi 配置反代）`)
      return []
    }
  })

  ipcMain.handle('anime:subscribe', async (_e, candidate: BangumiCandidate) => {
    if (!db) return
    const inCalendar = Boolean(calendarCache?.map.has(candidate.subjectId))
    const mode: AnimeMode =
      candidate.mode ??
      inferAnimeMode({
        inCalendar,
        airDate: candidate.airDate,
        totalEp: candidate.totalEp
      })
    const schedHit = lookupAnimeScheduleSlot(await loadScheduleMap(), candidate.subjectId)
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
    syncStateFromDb()
    showToast(`已加入${mode === 'backlog' ? '老番补番' : '连载追更'}：《${item.title}》`)
    if (mode === 'airing') {
      void refreshAiredEpisodesInBackground([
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
      if (!db) return
      const updated = db.updateAnimeSchedule(payload.id, payload)
      if (updated) {
        syncStateFromDb()
        if (typeof payload.pinned === 'boolean') {
          showToast(
            payload.pinned
              ? `《${updated.title}》已置顶到侧边与气泡`
              : `已取消《${updated.title}》置顶`
          )
        } else if (payload.mode === 'backlog') {
          showToast(`《${updated.title}》已移入老番补番`)
        } else if (payload.mode === 'airing') {
          showToast(`《${updated.title}》已设为连载新番`)
        } else {
          showToast(`已更新《${updated.title}》放送偏移`)
        }
      }
    }
  )

  ipcMain.handle('anime:set-status', (_e, id: string, status: AnimeCollectionStatus) => {
    if (!db) return
    const updated = db.updateAnimeCollectionStatus(id, status)
    if (!updated) return
    syncStateFromDb()
    const statusLabel: Record<AnimeCollectionStatus, string> = {
      watching: '在看',
      wish: '想看',
      on_hold: '搁置',
      completed: '看过'
    }
    showToast(`《${updated.title}》已移入「${statusLabel[status]}」`)
    if (updated.bgmSubjectId && bangumiToken) {
      void updateCollectionStatusOnBangumi(updated.bgmSubjectId, status, bangumiToken).catch(
        (err) => {
          const msg = err instanceof Error ? err.message : String(err)
          showToast(`本地已更新，Bangumi 写回失败：${msg}`)
        }
      )
    }
  })

  ipcMain.handle('anime:remove', (_e, id: string) => {
    if (!db) return
    const removed = db.deleteAnime(id)
    if (removed) {
      syncStateFromDb()
      showToast(`已取消订阅《${removed.title}》`, { kind: 'restore-anime', item: removed })
    }
  })

  ipcMain.handle(
    'bangumi:config',
    (
      _e,
      payload: {
        username: string
        token?: string
        clearToken?: boolean
        syncTypes?: AnimeCollectionStatus[]
      }
    ) => {
      state.bangumiUsername = payload.username.trim()
      db?.setSetting('bangumiUsername', state.bangumiUsername)
      if (payload.clearToken) {
        bangumiToken = ''
        db?.setSetting('bangumiToken', '')
      } else if (typeof payload.token === 'string' && payload.token.trim()) {
        bangumiToken = payload.token.trim()
        db?.setSetting('bangumiToken', encryptSecret(bangumiToken))
      }
      if (Array.isArray(payload.syncTypes) && payload.syncTypes.length > 0) {
        state.bangumiSyncTypes = payload.syncTypes
        db?.setSetting('bangumiSyncTypes', payload.syncTypes.join(','))
      }
      state.hasBangumiToken = Boolean(bangumiToken)
      broadcast()
      scheduleCloudSync()
      showToast('Bangumi 配置已保存')
    }
  )

  ipcMain.handle('bangumi:sync', async () => {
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

    syncProgressRunId += 1
    const myRunId = syncProgressRunId
    if (syncProgressClearTimer) {
      clearTimeout(syncProgressClearTimer)
      syncProgressClearTimer = null
    }
    state.bangumiSyncProgress = {
      active: true,
      stage: '正在拉取当季放送表…',
      current: 0,
      total: totalCategories,
      syncedItems: 0,
      percent: lastPercent
    }
    broadcast()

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
      broadcast()
    }

    const scheduleClearProgress = (delayMs: number): void => {
      if (syncProgressClearTimer) clearTimeout(syncProgressClearTimer)
      syncProgressClearTimer = setTimeout(() => {
        if (syncProgressRunId === myRunId) {
          state.bangumiSyncProgress = null
          broadcast()
        }
      }, delayMs)
    }

    try {
      const [calMap, schedMap] = await Promise.all([getCalendarMap(), loadScheduleMap()])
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

      const persistCategory = (status: AnimeCollectionStatus, entries: BangumiCollectionEntry[]): void => {
        if (!db || entries.length === 0) return
        const batchInputs: UpsertAnimeInput[] = []
        const metaList: { subjectId: number; inCalendar: boolean; airDate: string; needsEpRefresh: boolean }[] = []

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
            // 仅对「在看 + 连载新番」异步拉取最新已播集数
            needsEpRefresh: entry.collectionStatus === 'watching' && mode === 'airing'
          })
        }

        const saved = db.upsertAnimeBatch(batchInputs)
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
        syncStateFromDb()
      }

      const { resolvedUsername, items, failedStatuses } = await fetchUserCollections(
        state.bangumiUsername,
        selectedStatuses,
        bangumiToken,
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
      showToast(message)
      scheduleClearProgress(4_000)
      if (bgTargets.length > 0) {
        void refreshAiredEpisodesInBackground(bgTargets)
      }
      warmupWatchingPosters()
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
      showToast(`Bangumi 同步失败：${message}（请检查代理或在设置→Bangumi 配置反代）`)
      scheduleClearProgress(4_000)
      return { synced: 0, message }
    }
  })

  ipcMain.handle('kazumi:pick', async () => {
    const win = windows?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择 Kazumi 可执行文件',
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    state.kazumiPath = picked
    db?.setSetting('kazumiPath', picked)
    showToast('已更新 Kazumi 路径')
    return picked
  })

  ipcMain.handle('backup:run', () => {
    if (!db || !dataPaths) return state.backupInfo
    try {
      state.backupInfo = runDailyBackup(db, dataPaths.backupsDir, new Date(), 14, true)
      showToast(`备份完成：${state.backupInfo.lastBackupFile ?? ''}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      showToast(`备份失败：${msg}`)
    }
    return state.backupInfo
  })

  ipcMain.handle('kazumi:detect', () => {
    const detected = detectKazumiPath()
    const available = isKazumiPathAvailable(detected)
    state.kazumiPath = available ? detected : ''
    if (available) {
      db?.setSetting('kazumiPath', detected)
      showToast(
        detected.startsWith('msix:')
          ? '已自动识别 Windows 商店版 Kazumi'
          : `已识别 Kazumi：${detected}`
      )
    } else {
      db?.setSetting('kazumiPath', '')
      showToast('未检测到 Kazumi（看番将打开网页）')
    }
    broadcast()
    return state.kazumiPath
  })

  ipcMain.handle('kazumi:clear', () => {
    state.kazumiPath = ''
    db?.setSetting('kazumiPath', '')
    showToast('已清空外部播放器')
    broadcast()
  })

  ipcMain.handle('endpoints:get', () => ({ ...getPublicEndpoints() }))

  ipcMain.handle('endpoints:save', (_e, payload: Partial<PublicEndpointsConfig>) => {
    if (!dataPaths) return getPublicEndpoints()
    const clean: PublicEndpointsConfig = {
      bangumiApiProxyBase: normalizeHttpBaseUrl(payload.bangumiApiProxyBase),
      bangumiWebProxyBase: normalizeHttpBaseUrl(payload.bangumiWebProxyBase),
      bangumiImgProxyPrefix: normalizeHttpBaseUrl(payload.bangumiImgProxyPrefix),
      bangumiScheduleMapUrl: normalizeHttpBaseUrl(payload.bangumiScheduleMapUrl)
    }
    const endpointsPath = join(dataPaths.rootDir, 'endpoints.json')
    const hasAny = Boolean(
      clean.bangumiApiProxyBase ||
        clean.bangumiWebProxyBase ||
        clean.bangumiImgProxyPrefix ||
        clean.bangumiScheduleMapUrl
    )
    if (hasAny) {
      writeFileSync(endpointsPath, JSON.stringify(clean, null, 2), 'utf8')
      configurePublicEndpoints(clean)
      showToast('已保存自定义反代')
    } else {
      if (existsSync(endpointsPath)) unlinkSync(endpointsPath)
      resetPublicEndpoints()
      showToast('已恢复官方直连')
    }
    broadcast()
    return { ...getPublicEndpoints() }
  })

  ipcMain.handle('kazumi:open', (_e, title?: string, bgmSubjectId?: number | null) =>
    openKazumi(title, bgmSubjectId)
  )

  ipcMain.handle('agy:refresh', async () => refreshAgyQuota('manual'))

  ipcMain.handle(
    'agy:set-prefs',
    (
      _e,
      payload: {
        enabled?: boolean
        lowThresholdPct?: number
        notifyLow?: boolean
        notifyReset?: boolean
        notifyUrgent?: boolean
      }
    ) => {
      const wasEnabled = state.agyQuota.enabled
      if (typeof payload.enabled === 'boolean') {
        state.agyQuota.enabled = payload.enabled
        db?.setSetting('agyQuotaEnabled', payload.enabled ? '1' : '0')
      }
      if (
        payload.lowThresholdPct === 10 ||
        payload.lowThresholdPct === 20 ||
        payload.lowThresholdPct === 30
      ) {
        state.agyQuota.lowThresholdPct = payload.lowThresholdPct
        db?.setSetting('agyLowThresholdPct', String(payload.lowThresholdPct))
      }
      if (typeof payload.notifyLow === 'boolean') {
        state.agyQuota.notifyLow = payload.notifyLow
        db?.setSetting('agyNotifyLow', payload.notifyLow ? '1' : '0')
      }
      if (typeof payload.notifyReset === 'boolean') {
        state.agyQuota.notifyReset = payload.notifyReset
        db?.setSetting('agyNotifyReset', payload.notifyReset ? '1' : '0')
      }
      if (typeof payload.notifyUrgent === 'boolean') {
        state.agyQuota.notifyUrgent = payload.notifyUrgent
        db?.setSetting('agyNotifyUrgent', payload.notifyUrgent ? '1' : '0')
      }
      syncAgyQuotaWatcher()
      if (!wasEnabled && state.agyQuota.enabled) {
        void tickAgyQuotaWatcher()
      }
      broadcast()
      return state.agyQuota
    }
  )

  ipcMain.handle('agy:pick-cli', async () => {
    const win = windows?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择 agy 可执行文件',
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    state.agyQuota.cliPath = picked
    state.agyQuota.cliAvailable = isAgyCliAvailable(picked)
    state.agyQuota.lastError = state.agyQuota.cliAvailable ? null : '所选文件不可用'
    db?.setSetting('agyCliPath', picked)
    showToast('已更新 agy CLI 路径')
    broadcast()
    return picked
  })

  ipcMain.handle('agy:detect-cli', () => {
    const detected = detectAgyCliPath()
    const available = isAgyCliAvailable(detected)
    state.agyQuota.cliPath = detected
    state.agyQuota.cliAvailable = available
    state.agyQuota.lastError = available ? null : '未检测到本机 agy.exe，请手动选择'
    if (available) {
      db?.setSetting('agyCliPath', detected)
      showToast(`已识别 agy CLI：${detected}`)
    } else {
      showToast('未检测到本机 agy.exe，请手动选择')
    }
    broadcast()
    return detected
  })

  ipcMain.handle('folder:open', async (_e, kind: 'data' | 'notes' | 'attachments' | 'backups' | 'pets') => {
    if (!dataPaths) return
    const target =
      kind === 'notes'
        ? dataPaths.notesDir
        : kind === 'attachments'
          ? dataPaths.attachmentsDir
          : kind === 'backups'
            ? dataPaths.backupsDir
            : kind === 'pets'
              ? dataPaths.petsDir
              : dataPaths.rootDir
    const err = await shell.openPath(target)
    if (err) showToast(`打开目录失败：${err}`)
  })

  ipcMain.handle('url:open', async (_e, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        await shell.openExternal(parsed.href)
      }
    } catch {
      showToast('链接格式无效')
    }
  })

  ipcMain.handle('bangumi:open-web', async (_e, rawPath?: string) => {
    try {
      const resolved = await resolveBangumiWebUrl(rawPath)
      await shell.openExternal(resolved.url)
      if (resolved.viaProxy) {
        showToast('Bangumi 官方暂不可达，已切换自建反代打开')
      }
    } catch {
      showToast('打开 Bangumi 链接失败')
    }
  })

  ipcMain.handle('system:open-transparency-settings', async () => {
    try {
      await shell.openExternal('ms-settings:colors')
    } catch {
      showToast('无法打开 Windows 颜色设置，请手动前往 设置 → 个性化 → 颜色')
    }
  })

  ipcMain.handle('system:set-auto-launch', (_e, enabled: boolean) => {
    if (!app.isPackaged) {
      state.autoLaunch = false
      showToast('开机自启仅在打包后的 ReminNote.exe 中生效')
      broadcast()
      return
    }
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) })
    state.autoLaunch = Boolean(enabled)
    showToast(state.autoLaunch ? '已开启开机自动启动' : '已关闭开机自动启动')
    broadcast()
  })

  ipcMain.handle('fullscreen:check', async () => {
    const info = await queryFullscreenState()
    state.lastFullscreen = info
    broadcast()
    return info
  })

  // ==================== 桌宠引擎 IPC ====================
  ipcMain.handle('pet:set-widget-mode', (_e, mode: WidgetMode) => {
    if (mode !== 'bubble' && mode !== 'pet') return
    switchWidgetMode(mode)
  })

  ipcMain.handle('pet:set-scale', (_e, scale: PetScale) => {
    if (scale !== 'sm' && scale !== 'md' && scale !== 'lg') return
    if (state.petScale === scale) return
    state.petScale = scale
    db?.setSetting('petScale', scale)
    // 切换尺寸预设时销毁并重建 windows.pet，严禁动态 resize（防止 Windows 125% DPI 窗口膨胀）
    if (windows) {
      const oldWin = windows.pet
      let prevPos = savedPetPos
      if (!oldWin.isDestroyed()) {
        const [ox, oy] = oldWin.getPosition()
        prevPos = { x: ox, y: oy, dock: state.petDock }
      }
      hidePetPopupsImmediate()
      hideBubbleCardImmediate()
      const allowDock = skinHasPeekSprites()
      const nextWinSize = getPetWinSize(scale)
      const snapped = prevPos
        ? snapPetToDisplay(prevPos.x, prevPos.y, nextWinSize, allowDock)
        : null
      const preloadPath = join(__dirname, '../preload/index.js')
      const nextWin = createPetWindow(
        preloadPath,
        scale,
        snapped ? { x: snapped.x, y: snapped.y, dock: snapped.dock } : null,
        state.widgetMode === 'pet' && !petHiddenByFullscreen && !petHiddenByLock,
        allowDock
      )
      windows.pet = nextWin
      if (!oldWin.isDestroyed()) oldWin.destroy()
      const [nx, ny] = nextWin.getPosition()
      const finalSnap = snapPetToDisplay(nx, ny, nextWinSize, allowDock)
      savedPetPos = { x: finalSnap.x, y: finalSnap.y, dock: finalSnap.dock }
      state.petDock = finalSnap.dock
      state.petOnTaskbar = finalSnap.onTaskbar
      state.petPose = computeRestingPetPose()
      db?.setSetting('petPos', JSON.stringify(savedPetPos))
    }
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:set-skin', (_e, skinId: string) => {
    const found = loadedPetSkins.find((s) => s.summary.id === skinId)
    if (!found) return
    state.petSkinId = skinId
    db?.setSetting('petSkinId', skinId)
    if (!skinHasPeekSprites(found) && state.petDock !== 'free') {
      state.petDock = 'free'
      if (savedPetPos) {
        savedPetPos = { ...savedPetPos, dock: 'free' }
        persistPetPos()
      }
    }
    state.petPose = computeRestingPetPose()
    showToast(`已切换皮肤：${found.summary.name}`)
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle(
    'pet:set-prefs',
    (
      _e,
      payload: {
        patrolEnabled?: boolean
        chatterEnabled?: boolean
        contextAwareEnabled?: boolean
      }
    ) => {
      if (typeof payload.patrolEnabled === 'boolean') {
        state.petPatrolEnabled = payload.patrolEnabled
        db?.setSetting('petPatrolEnabled', payload.patrolEnabled ? '1' : '0')
      }
      if (typeof payload.chatterEnabled === 'boolean') {
        state.petChatterEnabled = payload.chatterEnabled
        db?.setSetting('petChatterEnabled', payload.chatterEnabled ? '1' : '0')
      }
      if (typeof payload.contextAwareEnabled === 'boolean') {
        state.petContextAwareEnabled = payload.contextAwareEnabled
        db?.setSetting('petContextAwareEnabled', payload.contextAwareEnabled ? '1' : '0')
        if (!payload.contextAwareEnabled) {
          state.petContextScene = 'normal'
          state.petPose = computeRestingPetPose()
        }
      }
      syncWinWatcher()
      syncPetTimers()
      refreshTrayMenu()
      broadcast()
    }
  )

  ipcMain.handle('pet:reload-skins', () => {
    reloadPetSkinsInternal()
    showToast(`已加载 ${state.petSkins.length} 款桌宠皮肤`)
    broadcast()
    return state.petSkins
  })

  ipcMain.on('pet:ignore-mouse', (_e, ignore: boolean) => {
    applyPetIgnoreMouse(ignore)
  })

  ipcMain.on('pet:hover-change', (_e, hovered: boolean) => {
    petHovered = hovered
    syncPetTimers()
    if (hovered) {
      if (petDragging || activePopup === 'menu') return
      if (bubbleCardHideTimer) {
        clearTimeout(bubbleCardHideTimer)
        bubbleCardHideTimer = null
      }
      if (
        !state.sideOpen &&
        windows &&
        !windows.bubbleCard.isDestroyed() &&
        !windows.bubbleCard.isVisible()
      ) {
        if (bubbleCardOpenTimer) clearTimeout(bubbleCardOpenTimer)
        bubbleCardOpenTimer = setTimeout(() => {
          bubbleCardOpenTimer = null
          if (
            petHovered &&
            !petDragging &&
            activePopup !== 'menu' &&
            !state.sideOpen &&
            windows &&
            !windows.bubbleCard.isDestroyed()
          ) {
            hidePetSpeechImmediate()
            const anchor = getActiveAnchor()
            positionBubbleCard(windows.bubbleCard, anchor.win, anchor.dock, anchor.size, anchor.pad)
            windows.bubbleCard.showInactive()
            refreshWindowMaterialNow(windows.bubbleCard, state.material, true)
            windows.bubbleCard.webContents.invalidate()
            activePopup = 'card'
            state.bubbleExpanded = true
            syncPetTimers()
            broadcast()
          }
        }, PET_HOVER_OPEN_DELAY_MS)
      }
      return
    }

    if (bubbleCardOpenTimer) {
      clearTimeout(bubbleCardOpenTimer)
      bubbleCardOpenTimer = null
    }
    if (!cardHovered && !orbHovered && !petHovered) {
      if (bubbleCardHideTimer) clearTimeout(bubbleCardHideTimer)
      bubbleCardHideTimer = setTimeout(() => {
        bubbleCardHideTimer = null
        if (!cardHovered && !orbHovered && !petHovered && windows && !windows.bubbleCard.isDestroyed()) {
          windows.bubbleCard.hide()
          if (activePopup === 'card') activePopup = 'none'
          state.bubbleExpanded = false
          syncPetTimers()
          broadcast()
        }
      }, BUBBLE_HIDE_DELAY_MS)
    }
  })

  ipcMain.on('pet:drag-start', () => {
    if (!windows || windows.pet.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const [wx, wy] = windows.pet.getPosition()
    petDragging = true
    petDragMoved = false
    petDragStartCursorX = cur.x
    petDragStartCursorY = cur.y
    petDragStartWinX = wx
    petDragStartWinY = wy
    if (bubbleCardOpenTimer) {
      clearTimeout(bubbleCardOpenTimer)
      bubbleCardOpenTimer = null
    }
    hidePetMenuImmediate()
    applyPetIgnoreMouse(false)
    syncPetTimers()
  })

  ipcMain.on('pet:drag-move', () => {
    if (!petDragging || !windows || windows.pet.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const dx = cur.x - petDragStartCursorX
    const dy = cur.y - petDragStartCursorY
    if (!petDragMoved && Math.hypot(dx, dy) < 5) return
    if (!petDragMoved) {
      petDragMoved = true
      state.petDragging = true
      state.petPose = 'drag'
      hideBubbleCardImmediate()
      hidePetPopupsImmediate()
      broadcast()
    }
    const winSize = getPetWinSize(state.petScale)
    const dragBounds = getVirtualDragBounds(cur)
    const next = clampBubbleRect(
      petDragStartWinX + dx,
      petDragStartWinY + dy,
      winSize,
      winSize,
      dragBounds,
      PET_PAD
    )
    setPetBounds(windows.pet, next.x, next.y, winSize)
  })

  ipcMain.on('pet:drag-end', () => {
    if (!petDragging) return
    petDragging = false
    state.petDragging = false
    if (petDragMoved && windows && !windows.pet.isDestroyed()) {
      const winSize = getPetWinSize(state.petScale)
      const [curX, curY] = windows.pet.getPosition()
      const snapped = snapPetToDisplay(curX, curY, winSize, skinHasPeekSprites())
      // 仅在真正触发吸附修正时才调 setPetBounds，避免自由停靠松手多余重绘引发发糊
      if (snapped.x !== curX || snapped.y !== curY) {
        setPetBounds(windows.pet, snapped.x, snapped.y, winSize)
      }
      savedPetPos = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      state.petDock = snapped.dock
      state.petOnTaskbar = snapped.onTaskbar
      db?.setSetting('petPos', JSON.stringify(savedPetPos))
      if (snapped.dock === 'left' || snapped.dock === 'right') {
        state.petFacing = snapped.dock === 'left' ? 'right' : 'left'
      }
      state.petPose = computeRestingPetPose()
    } else if (!petPoseResetTimer) {
      state.petPose = computeRestingPetPose()
    }
    petDragMoved = false
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:interact', (_e, zone: 'head' | 'body') => {
    performPetInteract(zone)
  })

  ipcMain.handle('pet:feed', () => {
    performPetFeed()
  })

  ipcMain.handle('bridge:set-config', async (_e, payload: { enabled?: boolean; port?: number }) => {
    if (typeof payload.enabled === 'boolean') {
      state.localBridge.enabled = payload.enabled
      db?.setSetting('localBridgeEnabled', payload.enabled ? '1' : '0')
    }
    if (typeof payload.port === 'number' && Number.isInteger(payload.port) && payload.port >= 1024 && payload.port <= 65535) {
      state.localBridge.port = payload.port
      db?.setSetting('localBridgePort', String(payload.port))
    }
    if (state.localBridge.enabled && !state.localBridge.token) {
      state.localBridge.token = generateLocalBridgeToken()
      db?.setSetting('localBridgeToken', encryptSecret(state.localBridge.token))
    }
    await syncLocalBridgeState()
    showToast(
      state.localBridge.error
        ? `本地联动接口启动失败：${state.localBridge.error}`
        : state.localBridge.enabled
          ? `本地联动接口已开启（127.0.0.1:${state.localBridge.port}）`
          : '本地联动接口已关闭'
    )
    return state.localBridge
  })

  ipcMain.handle('bridge:regenerate-token', async () => {
    state.localBridge.token = generateLocalBridgeToken()
    db?.setSetting('localBridgeToken', encryptSecret(state.localBridge.token))
    await syncLocalBridgeState()
    showToast('本地接口 Token 已重新生成，请同步更新外部客户端')
    return state.localBridge
  })

  ipcMain.handle(
    'sync:set-config',
    async (
      _e,
      payload: {
        enabled?: boolean
        mode?: 'webdav' | 'server'
        serverUrl?: string
        token?: string
        webdavUrl?: string
        webdavUsername?: string
        webdavPassword?: string
      }
    ) => {
      if (payload.mode === 'webdav' || payload.mode === 'server') {
        state.cloudSync.mode = payload.mode
        db?.setSetting('cloudSyncMode', payload.mode)
      }
      if (typeof payload.enabled === 'boolean') {
        state.cloudSync.enabled = payload.enabled
        db?.setSetting('cloudSyncEnabled', payload.enabled ? '1' : '0')
      }
      if (typeof payload.serverUrl === 'string') {
        const rawUrl = payload.serverUrl.trim()
        const normalized = normalizeSyncServerUrl(rawUrl)
        if (normalized || !rawUrl) {
          state.cloudSync.serverUrl = normalized
          db?.setSetting('cloudSyncUrl', normalized)
        } else {
          showToast('同步地址无效（公网需使用 https://）')
          return state.cloudSync
        }
      }
      if (typeof payload.token === 'string') {
        const trimmed = payload.token.trim()
        state.cloudSync.token = trimmed
        db?.setSetting('cloudSyncToken', encryptSecret(trimmed))
      }
      if (typeof payload.webdavUrl === 'string') {
        const rawDav = payload.webdavUrl.trim()
        const normalizedDav = normalizeSyncServerUrl(rawDav)
        if (normalizedDav || !rawDav) {
          state.cloudSync.webdavUrl = normalizedDav
          db?.setSetting('cloudSyncWebdavUrl', normalizedDav)
        } else {
          showToast('WebDAV 地址无效（公网需使用 https://）')
          return state.cloudSync
        }
      }
      if (typeof payload.webdavUsername === 'string') {
        const trimmedUser = payload.webdavUsername.trim()
        state.cloudSync.webdavUsername = trimmedUser
        db?.setSetting('cloudSyncWebdavUsername', trimmedUser)
      }
      if (typeof payload.webdavPassword === 'string') {
        state.cloudSync.webdavPassword = payload.webdavPassword
        db?.setSetting('cloudSyncWebdavPassword', encryptSecret(payload.webdavPassword))
      }
      state.cloudSync.lastError = null
      syncCloudSyncTimer()
      broadcast()
      if (isCloudSyncReady()) {
        await runCloudSyncNow(true)
      } else {
        showToast(
          state.cloudSync.enabled
            ? state.cloudSync.mode === 'webdav'
              ? '请填写完整的 WebDAV 地址、账号与应用密码'
              : '请填写完整的服务器地址与 Token'
            : '云同步已关闭'
        )
      }
      return state.cloudSync
    }
  )

  ipcMain.handle('sync:now', async () => {
    await runCloudSyncNow(true)
    return state.cloudSync
  })

  ipcMain.handle('sync:export-pairing', () => {
    if (state.cloudSync.mode === 'webdav') {
      return encodeWebDavPairingCode(
        state.cloudSync.webdavUrl,
        state.cloudSync.webdavUsername,
        state.cloudSync.webdavPassword
      )
    }
    return encodeSyncPairingCode(state.cloudSync.serverUrl, state.cloudSync.token)
  })

  ipcMain.on('pet:open-menu', () => {
    if (!windows || windows.petMenu.isDestroyed()) return
    hideBubbleCardImmediate()
    hidePetSpeechImmediate()
    activePopup = 'menu'
    syncPetTimers()
    const cursor = screen.getCursorScreenPoint()
    positionPetMenu(windows.petMenu, cursor)
    windows.petMenu.show()
    windows.petMenu.moveTop()
    windows.petMenu.focus()
    broadcast()
  })

  ipcMain.on('pet:close-menu', () => {
    hidePetMenuImmediate()
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:dismiss-speech', (_e, muteToday?: boolean) => {
    const alertId = state.petSpeech?.kind === 'alert' ? state.petSpeech.alertId : undefined
    hidePetSpeechImmediate()
    if (alertId) {
      const target = state.alerts.find((a) => a.id === alertId)
      if (
        muteToday &&
        target &&
        (target.allDayScope === 'single' || target.allDayScope === 'summary')
      ) {
        muteAllDayAlertToday(target)
      }
      state.alerts = state.alerts.filter((a) => a.id !== alertId)
    }
    cleanupAfterAlertResolved()
    state.petPose = computeRestingPetPose()
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:speech-action', () => {
    const speech = state.petSpeech
    if (!speech || speech.kind !== 'alert' || !speech.alertId) {
      hidePetSpeechImmediate()
      broadcast()
      return
    }
    const alertId = speech.alertId
    hidePetSpeechImmediate()
    const idx = state.alerts.findIndex((a) => a.id === alertId)
    if (idx === -1) {
      cleanupAfterAlertResolved()
      broadcast()
      return
    }
    const [item] = state.alerts.splice(idx, 1)
    if (item.isSummary) {
      openMain('schedule')
    } else if (item.kind === 'quota') {
      openMain('settings')
    } else if (item.kind === 'anime') {
      const bgmSubjectId = item.animeId && db ? db.getAnimeById(item.animeId)?.bgmSubjectId : null
      void openKazumi(item.title, bgmSubjectId)
      rewardPetForAction(2, 6, 'animeWatch', '白米饭 +2')
    } else if (item.taskId && db) {
      const res = db.toggleTask(item.taskId)
      syncStateFromDb()
      if (res?.task.status === 'done') {
        rewardPetForAction(1, 4, 'taskDone', '白米饭 +1')
        showToast(
          res.spawnedTask
            ? `已完成「${res.task.title}」，已生成下期任务`
            : `已完成「${res.task.title}」`,
          {
            kind: 'uncomplete-task',
            id: res.task.id,
            spawnedTaskId: res.spawnedTask?.id ?? null
          }
        )
      }
    }
    cleanupAfterAlertResolved()
    state.petPose = computeRestingPetPose()
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:snap-taskbar', () => {
    if (!windows || windows.pet.isDestroyed()) return
    const winSize = getPetWinSize(state.petScale)
    const [px, py] = windows.pet.getPosition()
    const { workArea } = screen.getDisplayNearestPoint({
      x: px + winSize / 2,
      y: py + winSize / 2
    })
    const taskbarY = workArea.y + workArea.height - winSize + PET_PAD - 2
    const nextX = Math.max(
      workArea.x - PET_PAD + 4,
      Math.min(workArea.x + workArea.width - winSize + PET_PAD - 4, px)
    )
    setPetBounds(windows.pet, nextX, taskbarY, winSize)
    savedPetPos = { x: nextX, y: taskbarY, dock: 'free' }
    state.petDock = 'free'
    state.petOnTaskbar = true
    state.petPatrolEnabled = true
    db?.setSetting('petPatrolEnabled', '1')
    db?.setSetting('petPos', JSON.stringify(savedPetPos))
    state.petPose = canPatrolNow() ? 'walk' : computeRestingPetPose()
    hidePetMenuImmediate()
    syncPetTimers()
    broadcast()
  })

  ipcMain.handle('pet:toggle-dock', () => {
    if (!windows || windows.pet.isDestroyed()) return
    if (!skinHasPeekSprites()) return
    const winSize = getPetWinSize(state.petScale)
    const [px, py] = windows.pet.getPosition()
    const display = screen.getDisplayNearestPoint({
      x: px + winSize / 2,
      y: py + winSize / 2
    })
    const { workArea } = display
    if (state.petDock === 'left' || state.petDock === 'right') {
      const centerX = Math.round(workArea.x + workArea.width - winSize - 72)
      const nextX = state.petDock === 'left' ? workArea.x + 24 : centerX
      setPetBounds(windows.pet, nextX, py, winSize)
      savedPetPos = { x: nextX, y: py, dock: 'free' }
      state.petDock = 'free'
      state.petOnTaskbar = workArea.y + workArea.height - winSize + PET_PAD - 2 - py <= 48
    } else {
      const allBounds = screen.getAllDisplays().map((d) => d.bounds)
      const targetDisplay = allBounds.reduce((best, cur) =>
        cur.x + cur.width > best.x + best.width ? cur : best
      )
      const rightX = targetDisplay.x + targetDisplay.width - winSize + PET_PAD
      const clampedY = Math.max(
        workArea.y - PET_PAD,
        Math.min(workArea.y + workArea.height - winSize + PET_PAD, py)
      )
      const snapped = snapPetToDisplay(rightX, clampedY, winSize, skinHasPeekSprites())
      setPetBounds(windows.pet, snapped.x, snapped.y, winSize)
      savedPetPos = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      state.petDock = snapped.dock
      state.petOnTaskbar = false
    }
    db?.setSetting('petPos', JSON.stringify(savedPetPos))
    state.petPose = computeRestingPetPose()
    hidePetMenuImmediate()
    syncPetTimers()
    broadcast()
  })
}

function refreshTrayMenu(): void {
  if (!tray) return
  const menu = Menu.buildFromTemplate([
    { label: '打开主窗口（日程）', click: () => openMain('schedule') },
    { label: '展开 / 收起侧边小窗', click: () => setSideOpen(!state.sideOpen) },
    { label: `快速记录（${state.hotkey}）`, click: () => toggleCapture() },
    { type: 'separator' },
    {
      label: state.widgetMode === 'pet' ? '切换为极简悬浮球' : '切换为 AI 娘桌宠',
      click: () => {
        const next: WidgetMode = state.widgetMode === 'pet' ? 'bubble' : 'pet'
        switchWidgetMode(next)
      }
    },
    ...(state.widgetMode === 'pet'
      ? [
          {
            label: `投喂零食（剩余 ${state.petProfile.snacks}）`,
            click: () => {
              if (!db) return
              const res = db.consumePetSnackAndFeed()
              state.petProfile = res.profile
              if (res.fed) {
                emitPetFx('snack', '好感 +6')
                speakFromBucket('feed', 'reaction', 'eat', 3600)
              } else {
                speakFromBucket('feedEmpty', 'reaction', undefined, 3600)
              }
              refreshTrayMenu()
              broadcast()
            }
          },
          ...(getCurrentPetSkin()?.summary.hasWalkSheet
            ? [
                {
                  label: state.petPatrolEnabled ? '暂停任务栏巡逻' : '开启任务栏巡逻',
                  click: () => {
                    state.petPatrolEnabled = !state.petPatrolEnabled
                    db?.setSetting('petPatrolEnabled', state.petPatrolEnabled ? '1' : '0')
                    syncPetTimers()
                    refreshTrayMenu()
                    broadcast()
                  }
                }
              ]
            : [])
        ]
      : []),
    { type: 'separator' },
    {
      label: '退出 ReminNote',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
  tray.setContextMenu(menu)
}

function setupTray(iconPath: string): void {
  const icon = nativeImage.createFromPath(iconPath)
  tray = new Tray(icon)
  tray.setToolTip('ReminNote v2.5 — 桌面防遗忘伴侣')
  tray.on('click', () => openMain())
  tray.on('double-click', () => openMain('schedule'))
  refreshTrayMenu()
}

// 单实例锁
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => openMain('schedule'))

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (navEvent, navUrl) => {
      const allowed =
        navUrl.startsWith('file://') ||
        (!app.isPackaged && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(navUrl))
      if (!allowed) navEvent.preventDefault()
    })
  })

  app.whenReady().then(() => {
    // 注入 Electron net.fetch，自动遵循系统代理并复用 Chromium 连接池
    setBangumiFetcher((url, init) => net.fetch(url, init))
    setBangumiDataFetcher((url, init) => net.fetch(url, init))
    const defaultBaseDir = app.isPackaged ? join(dirname(process.execPath), 'data') : join(process.cwd(), 'data')
    dataPaths = resolveDataPaths(process.env['REMINNOTE_DATA_DIR'] ?? defaultBaseDir)
    state.dataDir = dataPaths.rootDir

    // 读取可选本地反代配置文件 <dataDir>/endpoints.json（公开版默认不存在，全走官方直连）
    const endpointsPath = join(dataPaths.rootDir, 'endpoints.json')
    if (existsSync(endpointsPath)) {
      try {
        const raw = JSON.parse(readFileSync(endpointsPath, 'utf8')) as Partial<PublicEndpointsConfig>
        configurePublicEndpoints(raw)
      } catch {
        // 配置文件损坏时静默回退官方直连
      }
    }

    // 轻量运行异常记录（平时零写入，仅真正出错时写入 data/logs/error.log）
    const logsDir = dataPaths.logsDir
    process.on('uncaughtException', (err) => appendErrorLog(logsDir, 'uncaughtException', err))
    process.on('unhandledRejection', (reason) => appendErrorLog(logsDir, 'unhandledRejection', reason))
    app.on('render-process-gone', (_e, _wc, details) =>
      appendErrorLog(logsDir, 'render-process-gone', `${details.reason} (exitCode=${details.exitCode})`)
    )

    // 注册自定义协议读取本地附件图片与持久化番剧封面缓存
    protocol.handle('remin-asset', async (req) => {
      if (!dataPaths) return new Response('Not ready', { status: 503 })
      const parsed = new URL(req.url)
      if (parsed.hostname === 'poster') {
        const rawUrl = parsed.searchParams.get('url')
        if (!rawUrl) return new Response('Bad Request', { status: 400 })
        const cached = await getOrFetchPoster(dataPaths.postersDir, rawUrl, (u, init) =>
          net.fetch(u instanceof URL ? u.href : u, init)
        )
        if (!cached) return new Response('Not Found', { status: 404 })
        try {
          const buf = await readFile(cached.filePath)
          return new Response(new Uint8Array(buf), {
            status: 200,
            headers: {
              'Content-Type': cached.mime,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'public, max-age=31536000, immutable'
            }
          })
        } catch {
          return new Response('Not Found', { status: 404 })
        }
      }
      if (parsed.hostname === 'pet-builtin' || parsed.hostname === 'pet-user') {
        const parts = parsed.pathname.replace(/^\/+/, '').split('/')
        let skinId = ''
        let relFile = ''
        try {
          skinId = decodeURIComponent(parts[0] ?? '')
          relFile = parts.slice(1).map((p) => decodeURIComponent(p)).join('/')
        } catch {
          return new Response('Bad Request', { status: 400 })
        }
        if (!isSafeSkinId(skinId) || !relFile) {
          return new Response('Bad Request', { status: 400 })
        }
        const rootPetsDir =
          parsed.hostname === 'pet-builtin'
            ? resolveBuiltinPetsDir(app.isPackaged)
            : dataPaths.petsDir
        const skinDir = join(rootPetsDir, skinId)
        const filePath = resolveSafeSkinFilePath(skinDir, relFile)
        if (!filePath || !existsSync(filePath)) {
          return new Response('Not Found', { status: 404 })
        }
        const extOk = /\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(filePath)
        if (!extOk) return new Response('Forbidden', { status: 403 })
        const resp = await net.fetch(pathToFileURL(filePath).href)
        const headers = new Headers(resp.headers)
        headers.set('X-Content-Type-Options', 'nosniff')
        return new Response(resp.body, { status: resp.status, headers })
      }
      let safeName = ''
      try {
        safeName = basename(decodeURIComponent(parsed.pathname))
      } catch {
        return new Response('Bad Request', { status: 400 })
      }
      if (!safeName || !/\.(png|jpe?g|webp|gif)$/i.test(safeName)) {
        return new Response('Bad Request', { status: 400 })
      }
      const filePath = join(dataPaths.attachmentsDir, safeName)
      if (!existsSync(filePath)) return new Response('Not Found', { status: 404 })
      try {
        const realRoot = realpathSync(dataPaths.attachmentsDir)
        const realTarget = realpathSync(filePath)
        const prefix = realRoot.endsWith('\\') || realRoot.endsWith('/') ? realRoot : `${realRoot}${process.platform === 'win32' ? '\\' : '/'}`
        if (!realTarget.startsWith(prefix)) {
          return new Response('Forbidden', { status: 403 })
        }
      } catch {
        return new Response('Not Found', { status: 404 })
      }
      const resp = await net.fetch(pathToFileURL(filePath).href)
      const headers = new Headers(resp.headers)
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(resp.body, { status: resp.status, headers })
    })

    db = new ReminNoteDb(dataPaths.dbPath)
    prunePosterCache(dataPaths.postersDir)
    db.seedIfFirstRun(getWorkDate(new Date(), state.dayBoundaryHour), state.kazumiPath)
    loadSettingsFromDb()
    reloadPetSkinsInternal()
    // 皮肤加载完成后再按真实探头能力对持久化的桌宠坐标做一次吸附与姿态恢复
    if (savedPetPos) {
      const snapped = snapPetToDisplay(
        savedPetPos.x,
        savedPetPos.y,
        getPetWinSize(state.petScale),
        skinHasPeekSprites()
      )
      savedPetPos = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      state.petDock = snapped.dock
      state.petOnTaskbar = snapped.onTaskbar
      state.petPose = computeRestingPetPose()
    }
    // 每日自动备份快照（保留最近 14 份），失败不阻断启动
    try {
      state.backupInfo = runDailyBackup(db, dataPaths.backupsDir, new Date(), 14, false)
    } catch {
      state.backupInfo = getBackupInfo(dataPaths.backupsDir)
    }
    syncStateFromDb()
    warmupWatchingPosters()

    // 预热反重力额度缓存（仅读本地文件，不主动触发 CLI）
    const agyCache = loadAgyQuotaCache(getAgyQuotaCachePath())
    state.agyQuota.buckets = agyCache.buckets
    state.agyQuota.updatedAt = agyCache.updatedAt
    agyNotifiedLowKeys = agyCache.notifiedLowKeys
    agyNotifiedResetKeys = agyCache.notifiedResetKeys

    const preloadPath = join(__dirname, '../preload/index.js')
    const iconPath = join(__dirname, '../../resources/icon.png')

    // 创建窗口前先按已保存皮肤同步系统明暗主题，保证 DWM 材质与文字对比一致
    syncNativeTheme(state.skin)
    registerIpc()
    windows = {
      bubble: createBubbleWindow(preloadPath, savedBubblePos),
      bubbleCard: createBubbleCardWindow(preloadPath, state.material),
      side: createSideWindow(preloadPath, state.material),
      capture: createCaptureWindow(preloadPath, state.material),
      main: createMainWindow(preloadPath, state.material, iconPath),
      pet: createPetWindow(preloadPath, state.petScale, savedPetPos, false, skinHasPeekSprites()),
      petSpeech: createPetSpeechWindow(preloadPath, state.material),
      petMenu: createPetMenuWindow(preloadPath, state.material)
    }
    bindGlassMaterialGuard(windows.main, () => state.material, false)
    bindGlassMaterialGuard(windows.side, () => state.material, false)
    bindGlassMaterialGuard(windows.bubbleCard, () => state.material, true)
    bindGlassMaterialGuard(windows.capture, () => state.material, true)
    bindGlassMaterialGuard(windows.petSpeech, () => state.material, true)
    bindGlassMaterialGuard(windows.petMenu, () => state.material, true)
    windows.petMenu.on('blur', () => {
      if (windows && !windows.petMenu.isDestroyed() && windows.petMenu.isVisible()) {
        hidePetMenuImmediate()
        syncPetTimers()
        broadcast()
      }
    })
    if (state.widgetMode === 'pet') {
      windows.bubble.hide()
      windows.pet.once('ready-to-show', () => {
        if (state.widgetMode === 'pet' && !petHiddenByFullscreen && !petHiddenByLock) {
          windows?.pet.showInactive()
          syncPetTimers()
        }
      })
    }

    // 监听显示器热插拔 / 分辨率或 DPI 变更，自动重钳位悬浮球与桌宠位置并重绑原生磨砂
    const handleDisplayChange = (): void => {
      clampWidgetsToDisplays()
      if (windows) reapplyAllGlassMaterials(windows, state.material)
    }
    screen.on('display-metrics-changed', handleDisplayChange)
    screen.on('display-added', handleDisplayChange)
    screen.on('display-removed', handleDisplayChange)

    // 关闭主窗口时仅隐藏到托盘，保持后台气泡常驻
    windows.main.on('close', (e) => {
      if (!isQuitting) {
        e.preventDefault()
        windows?.main.hide()
      }
    })
    windows.main.on('focus', () => {
      refreshWindowsTransparency()
    })
    refreshWindowsTransparency()

    // 全局快录热键（Alt+Q 被占用时自动回退到备选组合）
    registerCaptureHotkey()

    // M2：进程内提醒调度器 + 休眠唤醒补弹
    scheduler = new ReminderScheduler({
      getConfig: () => ({
        dayBoundaryHour: state.dayBoundaryHour,
        quietEnabled: state.quietEnabled,
        quietStart: state.quietStart,
        quietEnd: state.quietEnd,
        allDayReminderIntervalHours: state.allDayReminderIntervalHours,
        allDayEvePreviewEnabled: state.allDayEvePreviewEnabled
      }),
      getDb: () => db,
      onDeliverAlert: (item) => {
        void deliverOrDeferAlert(item)
      },
      onWorkDateChanged: () => {
        if (db && dataPaths) {
          try {
            state.backupInfo = runDailyBackup(db, dataPaths.backupsDir, new Date(), 14, false)
          } catch {
            // 跨日备份失败不阻塞刷新
          }
          db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
          scheduleCloudSync()
        }
        syncAndBroadcast()
      },
      onQuietStateChanged: (inQuiet) => {
        state.inQuietHours = inQuiet
        if (!inQuiet && state.deferredAlerts.length > 0) {
          void flushDeferredAlerts('免打扰时段已结束')
        } else {
          broadcast()
        }
        syncPetTimers()
      }
    })
    scheduler.start()
    powerMonitor.on('lock-screen', () => {
      petHiddenByLock = true
      hidePetPopupsImmediate()
      syncPetTimers()
    })
    powerMonitor.on('unlock-screen', () => {
      petHiddenByLock = false
      if (state.widgetMode === 'pet' && !petHiddenByFullscreen) {
        showActiveWidget()
      }
      if (windows) reapplyAllGlassMaterials(windows, state.material)
      syncPetTimers()
    })
    powerMonitor.on('suspend', () => {
      petHiddenByLock = true
      syncPetTimers()
    })
    powerMonitor.on('resume', () => {
      petHiddenByLock = false
      scheduler?.onSystemResume()
      if (state.widgetMode === 'pet' && !petHiddenByFullscreen) {
        showActiveWidget()
      }
      if (windows) reapplyAllGlassMaterials(windows, state.material)
      syncPetTimers()
      if (state.agyQuota.enabled) {
        void tickAgyQuotaWatcher()
      }
      if (state.cloudSync.enabled) {
        void runCloudSyncNow(false)
      }
      ensureDesktopRollingRepeats(true)
      void autoDemoteFinishedAiringAnime()
    })

    syncWinWatcher()
    syncWidgetHitTestTimer()
    syncAgyQuotaWatcher()
    void syncLocalBridgeState()
    syncCloudSyncTimer()
    cloudSyncStartTimer = setTimeout(() => {
      cloudSyncStartTimer = null
      void runCloudSyncNow(false)
    }, 3000)
    agyQuotaStartTimer = setTimeout(() => {
      agyQuotaStartTimer = null
      void tickAgyQuotaWatcher()
    }, 2000)
    setupTray(iconPath)
    openMain('schedule')
    void backfillDefaultAnimeSchedules()
    ensureDesktopRollingRepeats(true)
    void autoDemoteFinishedAiringAnime()
  })

  app.on('window-all-closed', () => {
    // 托盘常驻，不随窗口关闭退出
  })

  app.on('will-quit', () => {
    scheduler?.stop()
    scheduler = null
    winWatcher?.stop()
    winWatcher = null
    globalShortcut.unregisterAll()
    if (delayTimer) clearInterval(delayTimer)
    if (fsPollTimer) clearInterval(fsPollTimer)
    if (exitCooldownTimer) clearTimeout(exitCooldownTimer)
    if (toastClearTimer) clearTimeout(toastClearTimer)
    if (syncProgressClearTimer) clearTimeout(syncProgressClearTimer)
    if (bubbleCardOpenTimer) clearTimeout(bubbleCardOpenTimer)
    if (bubbleCardHideTimer) clearTimeout(bubbleCardHideTimer)
    if (petPatrolTimer) clearInterval(petPatrolTimer)
    if (petChatterTimer) clearTimeout(petChatterTimer)
    if (petSpeechTimer) clearTimeout(petSpeechTimer)
    if (petPoseResetTimer) clearTimeout(petPoseResetTimer)
    if (petFxClearTimer) clearTimeout(petFxClearTimer)
    if (petExitFsTimer) clearTimeout(petExitFsTimer)
    if (widgetHitTestTimer) clearInterval(widgetHitTestTimer)
    if (agyQuotaTimer) clearInterval(agyQuotaTimer)
    if (agyQuotaStartTimer) clearTimeout(agyQuotaStartTimer)
    if (cloudSyncDebounceTimer) clearTimeout(cloudSyncDebounceTimer)
    if (cloudSyncPollTimer) clearInterval(cloudSyncPollTimer)
    if (cloudSyncStartTimer) clearTimeout(cloudSyncStartTimer)
    void localBridge?.stop()
    localBridge = null
    cloudSync = null
    persistPetPos()
    db?.close()
    db = null
    tray?.destroy()
  })
}
