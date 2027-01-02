import type {
  AlertItem,
  AppState,
  PetPopupMode,
  PetPose,
  UndoAction,
  WidgetMode
} from '../../shared/types'
import type { AnimeScheduleService } from '../animeScheduleService'
import type { ReminNoteDb } from '../db'
import type { DataPaths } from '../paths'
import type { LoadedPetSkin } from '../petSkins'
import type { AppWindows, BubblePos } from '../windows'

export type MainIpcContext = {
  state: AppState
  preloadPath: string
  animeSchedule: AnimeScheduleService
  getDb: () => ReminNoteDb | null
  getDataPaths: () => DataPaths | null
  getWindows: () => AppWindows | null
  getBangumiToken: () => string
  setBangumiToken: (token: string) => void
  getLoadedPetSkins: () => LoadedPetSkin[]

  getSavedBubblePos: () => BubblePos | null
  setSavedBubblePos: (pos: BubblePos | null) => void
  getSavedPetPos: () => BubblePos | null
  setSavedPetPos: (pos: BubblePos | null) => void
  getActivePopup: () => PetPopupMode
  setActivePopup: (mode: PetPopupMode) => void
  getOrbHovered: () => boolean
  setOrbHovered: (v: boolean) => void
  getCardHovered: () => boolean
  setCardHovered: (v: boolean) => void
  getPetHovered: () => boolean
  setPetHovered: (v: boolean) => void
  getBubbleDragging: () => boolean
  setBubbleDragging: (v: boolean) => void
  getBubbleDragMoved: () => boolean
  setBubbleDragMoved: (v: boolean) => void
  getPetDragging: () => boolean
  setPetDragging: (v: boolean) => void
  getPetDragMoved: () => boolean
  setPetDragMoved: (v: boolean) => void
  isPetHiddenByFullscreen: () => boolean
  isPetHiddenByLock: () => boolean

  getBubbleCardOpenTimer: () => NodeJS.Timeout | null
  setBubbleCardOpenTimer: (t: NodeJS.Timeout | null) => void
  getBubbleCardHideTimer: () => NodeJS.Timeout | null
  setBubbleCardHideTimer: (t: NodeJS.Timeout | null) => void
  getPetPoseResetTimer: () => NodeJS.Timeout | null
  getToastClearTimer: () => NodeJS.Timeout | null
  nextSyncProgressRunId: () => number
  getSyncProgressRunId: () => number
  getSyncProgressClearTimer: () => NodeJS.Timeout | null
  setSyncProgressClearTimer: (t: NodeJS.Timeout | null) => void

  toAssetUrl: (fileName: string) => string
  syncStateFromDb: () => void
  buildRedactedState: () => AppState
  resetPetIgnoreMouseCache: () => void
  broadcast: () => void
  showToast: (text: string, undoAction?: UndoAction) => void
  syncNativeTheme: (skin: AppState['skin']) => void
  refreshWindowsTransparency: () => void
  setSideOpen: (open: boolean) => void
  openMain: (page?: string) => void
  toggleCapture: () => void
  applyBubbleIgnoreMouse: (ignore: boolean) => void
  applyPetIgnoreMouse: (ignore: boolean) => void
  getActiveAnchor: () => {
    win: Electron.BrowserWindow | undefined
    dock: AppState['bubbleDock']
    size: number
    pad: number
  }
  hidePetSpeechImmediate: () => void
  hidePetMenuImmediate: () => void
  hidePetPopupsImmediate: () => void
  hideBubbleCardImmediate: () => void
  hasActiveUrgentAlert: () => boolean
  syncPetTimers: () => void
  syncWinWatcher: () => void
  refreshTrayMenu: () => void
  rewardPetForAction: (
    snacks: number,
    xp: number,
    bucket: 'taskDone' | 'noteSaved' | 'animeWatch',
    fxLabel: string
  ) => void
  flushDeferredAlerts: (toastLabel: string) => Promise<void>
  scheduleAlert: (kind: 'anime' | 'task', delaySec?: number) => void
  computeRestingPetPose: () => PetPose
  cleanupAfterAlertResolved: () => void
  presentNextPetAlert: () => boolean
  completeTaskIdempotent: (taskId: string) => void
  clearAllAlerts: () => void
  muteAllDayAlertToday: (item: AlertItem) => void
  openKazumi: (title?: string, bgmSubjectId?: number | null) => Promise<void>
  performToggleTask: (id: string) => void
  performWatchAnime: (id: string) => void
  performPetInteract: (zone: 'head' | 'body') => void
  performPetFeed: () => void
  warmupWatchingPosters: () => void
  refreshAgyQuota: (
    reason: 'manual' | 'process-started' | 'interval' | 'reset-due'
  ) => Promise<AppState['agyQuota']>
  syncAgyQuotaWatcher: () => void
  tickAgyQuotaWatcher: () => Promise<void>
  switchWidgetMode: (mode: WidgetMode) => void
  skinHasPeekSprites: (skin?: LoadedPetSkin | null) => boolean
  persistPetPos: () => void
  reloadPetSkinsInternal: () => void
  canPatrolNow: () => boolean
  generateLocalBridgeToken: () => string
  syncLocalBridgeState: () => Promise<void>
  isCloudSyncReady: () => boolean
  scheduleCloudSync: () => void
  runCloudSyncNow: (manual?: boolean) => Promise<void>
  syncCloudSyncTimer: () => void
}
