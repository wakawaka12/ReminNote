import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import {
  app,
  globalShortcut,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  protocol,
  screen,
  shell,
  Tray
} from 'electron'
import { evaluateQuotaAlerts, findDueResetBuckets } from '../shared/agyQuota'
import {
  computeSubReadySlot,
  selectActiveBacklogAnime,
  selectTodayAiringAnime
} from '../shared/anime'
import { BUBBLE_ORB_PAD, BUBBLE_WIN_SIZE } from '../shared/bubble'
import { getWorkDate, parseDayBoundaryHour } from '../shared/date'
import { parseCaptureInput } from '../shared/nlp'
import {
  DEFAULT_PET_HIT_BOX,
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
import { enqueueAlertItem, getNextWorkDayStartTimestamp, isWithinQuietHours } from '../shared/scheduler'
import type {
  AlertItem,
  AnimeCollectionStatus,
  AppState,
  PetContextScene,
  PetDialogueBucket,
  PetFxEvent,
  PetPopupMode,
  PetPose,
  SkinId,
  UndoAction,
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
import { createAnimeScheduleService } from './animeScheduleService'
import { registerAssetProtocol } from './assetProtocol'
import { getBackupInfo, runDailyBackup } from './backup'
import { registerAllMainIpc } from './ipc'
import {
  markEpisodeWatchedOnBangumi,
  resolveBangumiWebUrl,
  setBangumiFetcher
} from './bangumi'
import {
  setBangumiDataFetcher
} from './bangumiData'
import { ReminNoteCloudSync } from './cloudSync'
import { ReminNoteDb } from './db'
import { ReminNoteLocalBridge, type LocalBridgeBinary } from './localBridge'
import {
  configurePublicEndpoints,
  type PublicEndpointsConfig
} from '../shared/endpoints'
import {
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
  loadAllPetSkins,
  resolveBuiltinPetsDir,
  resolveSafeSkinFilePath,
  type LoadedPetSkin
} from './petSkins'
import { getOrFetchPoster, prunePosterCache, warmupPosterCache } from './posterCache'
import { ReminderScheduler } from './scheduler'
import { decryptSecret, encryptSecret } from './secretStore'
import { WinForegroundWatcher, type WinForegroundSample } from './winWatcher'
import {
  bindGlassMaterialGuard,
  createBubbleCardWindow,
  createBubbleWindow,
  createCaptureWindow,
  createMainWindow,
  createPetMenuWindow,
  createPetSpeechWindow,
  createPetWindow,
  createSideWindow,
  positionBubble,
  positionBubbleCard,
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
let lastSyncDirtySignature = ''
let suppressNextCloudSyncSchedule = false

let windows: AppWindows | null = null
let tray: Tray | null = null
let dataPaths: DataPaths | null = null
let db: ReminNoteDb | null = null
let scheduler: ReminderScheduler | null = null
let bangumiToken = ''
const WIDGET_HIT_TEST_INTERVAL_MS = 80
let widgetHitTestTimer: NodeJS.Timeout | null = null
let lastPetIgnoreMouse = true
let lastBubbleIgnoreMouse = true

function resetPetIgnoreMouseCache(): void {
  lastPetIgnoreMouse = true
}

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

const animeSchedule = createAnimeScheduleService({
  getDb: () => db,
  getDataPaths: () => dataPaths,
  getBangumiToken: () => bangumiToken,
  syncStateFromDb,
  syncAndBroadcast,
  scheduleCloudSync
})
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
let petDragging = false
let petDragMoved = false
let petPatrolTimer: NodeJS.Timeout | null = null
let petChatterTimer: NodeJS.Timeout | null = null
let petSpeechTimer: NodeJS.Timeout | null = null
let petPoseResetTimer: NodeJS.Timeout | null = null
let petFxClearTimer: NodeJS.Timeout | null = null
let petExitFsTimer: NodeJS.Timeout | null = null
let alertPresentTimer: NodeJS.Timeout | null = null
let pendingAlertBurstCandidate: AlertItem | null = null
let pendingAlertBurstUrgent = false
let lastFullscreenQueryAt = 0
let fullscreenQueryInFlight: Promise<AppState['lastFullscreen']> | null = null
let petSpeechId = 0
let petFxId = 0
let lastDialogueLine: string | null = null
let lastContextChatterAt = 0
let petHiddenByFullscreen = false
let petHiddenByLock = false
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
    title?: string
    sub?: string
    kind: 'chatter' | 'reaction' | 'alert'
    durationMs?: number
    alertId?: string
    alertKind?: 'anime' | 'task' | 'quota'
    allDayScope?: AlertItem['allDayScope']
    isSummary?: boolean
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
    title: options.title,
    sub: options.sub,
    text,
    speaker: skin?.summary.name ?? '大肥鱼',
    kind: options.kind,
    alertId: options.alertId,
    alertKind: options.alertKind,
    allDayScope: options.allDayScope,
    isSummary: options.isSummary,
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
  const wasVisible = windows.petSpeech.isVisible()
  if (isUrgent) {
    windows.pet.setAlwaysOnTop(true, 'screen-saver')
    windows.pet.showInactive()
    windows.pet.moveTop()
    windows.petSpeech.setAlwaysOnTop(true, 'screen-saver')
  }
  if (!wasVisible) {
    windows.petSpeech.showInactive()
    refreshWindowMaterialNow(windows.petSpeech, state.material, true)
  }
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
    if (state.alerts.length === 0 && state.petContextScene !== 'anime' && !state.inQuietHours) {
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
    if (exitCooldownTimer) {
      clearTimeout(exitCooldownTimer)
      exitCooldownTimer = null
    }
    if (fsPollTimer) {
      clearInterval(fsPollTimer)
      fsPollTimer = null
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
    if (fsPollTimer) {
      clearInterval(fsPollTimer)
      fsPollTimer = null
    }
    if (exitCooldownTimer) {
      clearTimeout(exitCooldownTimer)
      exitCooldownTimer = null
    }
    if (!petExitFsTimer) {
      petExitFsTimer = setTimeout(() => {
        petExitFsTimer = null
        petHiddenByFullscreen = false
        if (!petHiddenByLock) {
          showActiveWidget()
        }
        if (!state.inQuietHours) void flushDeferredAlerts('已退出全屏')
        if (state.widgetMode === 'pet' && !petHiddenByLock && state.alerts.length > 0) {
          presentNextPetAlert()
        }
        syncPetTimers()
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
      // 关闭侧边栏保持桌宠原地不动，若有未读提醒则重新弹出气泡
      if (!petHiddenByFullscreen && !petHiddenByLock && !windows.pet.isDestroyed() && !windows.pet.isVisible()) {
        showActiveWidget()
      }
      if (!petHiddenByFullscreen && !petHiddenByLock && state.alerts.length > 0) {
        presentNextPetAlert()
      } else {
        state.petPose = computeRestingPetPose()
      }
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

function canPresentPetAlert(item: AlertItem | undefined): item is AlertItem {
  return Boolean(
    item &&
      state.widgetMode === 'pet' &&
      (item.urgent || (!state.sideOpen && !petHiddenByFullscreen && !petHiddenByLock))
  )
}

function presentPetAlert(item: AlertItem): void {
  const isUrgent = Boolean(item.urgent)
  if (windows && !windows.pet.isDestroyed()) {
    if (isUrgent) {
      windows.pet.setAlwaysOnTop(true, 'screen-saver')
      windows.pet.showInactive()
      windows.pet.moveTop()
    } else {
      showActiveWidget()
    }
  }
  state.petPose = 'alert'
  const skin = getCurrentPetSkin()
  const bucket: PetDialogueBucket = item.kind === 'anime' ? 'alertAnime' : 'alertTask'
  const picked = skin ? pickDialogueLine(skin.dialogue, bucket) : null
  const alertTitle = item.kind === 'anime' ? `《${item.title}》` : item.title
  const fallbackLine = picked ?? (item.kind === 'anime' ? '新番已更新' : '提醒时间到')
  showPetSpeech(fallbackLine, {
    title: alertTitle,
    sub: item.sub,
    kind: 'alert',
    alertId: item.id,
    alertKind: item.kind,
    allDayScope: item.allDayScope,
    isSummary: item.isSummary,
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
}

function clearAlertBurstState(): void {
  if (alertPresentTimer) {
    clearTimeout(alertPresentTimer)
    alertPresentTimer = null
  }
  pendingAlertBurstCandidate = null
  pendingAlertBurstUrgent = false
}

function clearAllAlerts(): void {
  state.alerts = []
  state.deferredAlerts = []
  clearAlertBurstState()
  cleanupAfterAlertResolved()
  showToast('已恢复静息半藏气泡')
  broadcast()
}

function presentNextPetAlert(): boolean {
  const next = state.alerts[0]
  if (canPresentPetAlert(next)) {
    presentPetAlert(next)
    return true
  }
  if (state.petSpeech?.kind === 'alert') {
    hidePetSpeechImmediate()
  }
  state.petPose = computeRestingPetPose()
  return false
}

function cleanupAfterAlertResolved(): void {
  // 若桌宠气泡中展示的提醒已被完成/删除/清空，优先无缝衔接队首下一条提醒，否则关闭残留气泡并复位姿态
  if (
    state.petSpeech?.kind === 'alert' &&
    (!state.petSpeech.alertId || !state.alerts.some((a) => a.id === state.petSpeech?.alertId))
  ) {
    if (canPresentPetAlert(state.alerts[0])) {
      presentPetAlert(state.alerts[0])
    } else {
      hidePetSpeechImmediate()
      state.petPose = computeRestingPetPose()
    }
  }
  // 队列彻底清空时（含此前点击右上角 × 收起气泡场景），无条件复位姿态与巡逻
  if (state.alerts.length === 0) {
    if (state.petSpeech?.kind === 'alert') {
      hidePetSpeechImmediate()
    }
    state.petPose = computeRestingPetPose()
    syncPetTimers()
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
  // 侧边小窗展开时，悬浮球穿透提醒处理完后自动重新隐藏悬浮球
  if (
    state.widgetMode === 'bubble' &&
    state.sideOpen &&
    !hasActiveUrgentAlert() &&
    windows &&
    !windows.bubble.isDestroyed() &&
    windows.bubble.isVisible()
  ) {
    windows.bubble.hide()
  }
  syncFullscreenHideAfterAlertChange()
}

function flushAlertBurstPresentation(): void {
  alertPresentTimer = null
  const candidate = pendingAlertBurstCandidate
  const urgentChime = pendingAlertBurstUrgent
  pendingAlertBurstCandidate = null
  pendingAlertBurstUrgent = false

  if (state.alerts.length === 0) {
    broadcast()
    return
  }

  let target =
    candidate && state.alerts.some((a) => a.id === candidate.id)
      ? candidate
      : state.alerts[0]
  const firstUrgent = state.alerts.find((a) => a.urgent)
  if (firstUrgent && !target.urgent) {
    target = firstUrgent
  }
  const isUrgent = Boolean(target.urgent)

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

  if (state.widgetMode === 'pet' && canPresentPetAlert(target)) {
    const showingLiveAlert =
      state.petSpeech?.kind === 'alert' &&
      Boolean(state.petSpeech.alertId && state.alerts.some((a) => a.id === state.petSpeech?.alertId))
    if (!showingLiveAlert || (isUrgent && !state.petSpeech?.urgent)) {
      presentPetAlert(target)
    }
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

  sendChime(urgentChime || isUrgent)
  broadcast()
}

function deliverAlert(item: AlertItem): void {
  state.alerts = enqueueAlertItem(state.alerts, item, 10)
  if (!pendingAlertBurstCandidate || (item.urgent && !pendingAlertBurstCandidate.urgent)) {
    pendingAlertBurstCandidate = item
  }
  pendingAlertBurstUrgent = pendingAlertBurstUrgent || Boolean(item.urgent)
  if (!alertPresentTimer) {
    alertPresentTimer = setTimeout(flushAlertBurstPresentation, 120)
  }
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
  const now = Date.now()
  if (
    (winWatcher && lastWinWatcherSampleAt > 0 && now - lastWinWatcherSampleAt < 6500) ||
    (lastFullscreenQueryAt > 0 && now - lastFullscreenQueryAt < 6500)
  ) {
    return state.lastFullscreen
  }
  if (fullscreenQueryInFlight) {
    return fullscreenQueryInFlight
  }
  fullscreenQueryInFlight = queryFullscreenState()
    .then((info) => {
      state.lastFullscreen = info
      lastFullscreenQueryAt = Date.now()
      return info
    })
    .finally(() => {
      fullscreenQueryInFlight = null
    })
  return fullscreenQueryInFlight
}

async function flushDeferredAlerts(toastLabel: string): Promise<void> {
  if (state.deferredAlerts.length === 0) return
  const fsInfo = await getFullscreenStateCached()
  if (fsInfo.isFullscreen) {
    startFullscreenWatcher()
    broadcast()
    return
  }
  if (petExitFsTimer) {
    clearTimeout(petExitFsTimer)
    petExitFsTimer = null
  }
  petHiddenByFullscreen = false
  const nowMs = Date.now()
  const queued = state.deferredAlerts.splice(0, state.deferredAlerts.length)
  for (const item of queued) {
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
  // 常驻 WinForegroundWatcher 已在运行时由其单轨驱动退出全屏，避免双定时器竞态
  if (winWatcher || fsPollTimer) return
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
          sub: nextTask ? '到点提醒' : '示例测试计划',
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
    if (res.changedTasks && db) {
      const dbRef = db
      state.alerts = state.alerts.filter((a) => !a.taskId || dbRef.getTaskById(a.taskId)?.status === 'open')
      state.deferredAlerts = state.deferredAlerts.filter(
        (a) => !a.taskId || dbRef.getTaskById(a.taskId)?.status === 'open'
      )
      cleanupAfterAlertResolved()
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

function completeTaskIdempotent(taskId: string): void {
  state.alerts = state.alerts.filter((a) => a.taskId !== taskId)
  state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== taskId)
  if (!db) return
  const existing = db.getTaskById(taskId)
  if (!existing) {
    syncStateFromDb()
    return
  }
  if (existing.status === 'done') {
    syncStateFromDb()
    showToast(`「${existing.title}」已完成`)
    return
  }
  const res = db.toggleTask(taskId)
  if (res?.task.repeatRule !== 'none' && res?.task.status === 'done') {
    db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
  }
  syncStateFromDb()
  if (res?.task.status === 'done') {
    scheduleCloudSync()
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

function performPetInteract(zone: 'head' | 'body'): boolean {
  // 若此前点了 × 收起气泡但仍有未读提醒角标，单击桌宠优先重新展开提醒队列
  if (state.alerts.length > 0 && state.petSpeech?.kind !== 'alert') {
    if (presentNextPetAlert()) {
      syncPetTimers()
      broadcast()
      return true
    }
  }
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
  registerAllMainIpc({
    state,
    preloadPath: join(__dirname, '../preload/index.js'),
    animeSchedule,
    getDb: () => db,
    getDataPaths: () => dataPaths,
    getWindows: () => windows,
    getBangumiToken: () => bangumiToken,
    setBangumiToken: (t) => { bangumiToken = t },
    getLoadedPetSkins: () => loadedPetSkins,
    getSavedBubblePos: () => savedBubblePos,
    setSavedBubblePos: (v) => { savedBubblePos = v },
    getSavedPetPos: () => savedPetPos,
    setSavedPetPos: (v) => { savedPetPos = v },
    getActivePopup: () => activePopup,
    setActivePopup: (v) => { activePopup = v },
    getOrbHovered: () => orbHovered,
    setOrbHovered: (v) => { orbHovered = v },
    getCardHovered: () => cardHovered,
    setCardHovered: (v) => { cardHovered = v },
    getPetHovered: () => petHovered,
    setPetHovered: (v) => { petHovered = v },
    getBubbleDragging: () => bubbleDragging,
    setBubbleDragging: (v) => { bubbleDragging = v },
    getBubbleDragMoved: () => bubbleDragMoved,
    setBubbleDragMoved: (v) => { bubbleDragMoved = v },
    getPetDragging: () => petDragging,
    setPetDragging: (v) => { petDragging = v },
    getPetDragMoved: () => petDragMoved,
    setPetDragMoved: (v) => { petDragMoved = v },
    isPetHiddenByFullscreen: () => petHiddenByFullscreen,
    isPetHiddenByLock: () => petHiddenByLock,
    getBubbleCardOpenTimer: () => bubbleCardOpenTimer,
    setBubbleCardOpenTimer: (t) => { bubbleCardOpenTimer = t },
    getBubbleCardHideTimer: () => bubbleCardHideTimer,
    setBubbleCardHideTimer: (t) => { bubbleCardHideTimer = t },
    getPetPoseResetTimer: () => petPoseResetTimer,
    getToastClearTimer: () => toastClearTimer,
    nextSyncProgressRunId: () => { syncProgressRunId += 1; return syncProgressRunId },
    getSyncProgressRunId: () => syncProgressRunId,
    getSyncProgressClearTimer: () => syncProgressClearTimer,
    setSyncProgressClearTimer: (t) => { syncProgressClearTimer = t },
    toAssetUrl,
    syncStateFromDb,
    buildRedactedState,
    resetPetIgnoreMouseCache,
    broadcast,
    showToast,
    syncNativeTheme,
    refreshWindowsTransparency,
    setSideOpen,
    openMain,
    toggleCapture,
    applyBubbleIgnoreMouse,
    applyPetIgnoreMouse,
    getActiveAnchor,
    hidePetSpeechImmediate,
    hidePetMenuImmediate,
    hidePetPopupsImmediate,
    hideBubbleCardImmediate,
    hasActiveUrgentAlert,
    syncPetTimers,
    syncWinWatcher,
    refreshTrayMenu,
    rewardPetForAction,
    flushDeferredAlerts,
    scheduleAlert,
    computeRestingPetPose,
    cleanupAfterAlertResolved,
    presentNextPetAlert,
    completeTaskIdempotent,
    clearAllAlerts,
    muteAllDayAlertToday,
    openKazumi,
    performToggleTask,
    performWatchAnime,
    performPetInteract,
    performPetFeed,
    warmupWatchingPosters,
    refreshAgyQuota,
    syncAgyQuotaWatcher,
    tickAgyQuotaWatcher,
    switchWidgetMode,
    skinHasPeekSprites,
    persistPetPos,
    reloadPetSkinsInternal,
    canPatrolNow,
    generateLocalBridgeToken,
    syncLocalBridgeState,
    isCloudSyncReady,
    scheduleCloudSync,
    runCloudSyncNow,
    syncCloudSyncTimer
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
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.wakawaka12.reminnote')
  }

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
    registerAssetProtocol({
      getDataPaths: () => dataPaths,
      isPackaged: () => app.isPackaged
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
        if (state.alerts.length > 0) presentNextPetAlert()
      }
      if (windows) reapplyAllGlassMaterials(windows, state.material)
      syncPetTimers()
      broadcast()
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
        if (state.alerts.length > 0) presentNextPetAlert()
      }
      if (windows) reapplyAllGlassMaterials(windows, state.material)
      syncPetTimers()
      broadcast()
      if (state.agyQuota.enabled) {
        void tickAgyQuotaWatcher()
      }
      if (state.cloudSync.enabled) {
        void runCloudSyncNow(false)
      }
      ensureDesktopRollingRepeats(true)
      void animeSchedule.autoDemoteFinishedAiringAnime()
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
    void animeSchedule.backfillDefaultAnimeSchedules()
    ensureDesktopRollingRepeats(true)
    void animeSchedule.autoDemoteFinishedAiringAnime()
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
    if (alertPresentTimer) clearTimeout(alertPresentTimer)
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
