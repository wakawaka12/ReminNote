export type SkinId = 'mica' | 'acrylic' | 'dusk'
export type GlassMaterial = 'acrylic' | 'mica' | 'none'

export type TaskKind = 'anytime' | 'time' | 'range'
export type TaskRepeatRule = 'none' | 'daily' | 'weekday' | 'weekly'
export type TaskStatus = 'open' | 'done' | 'dismissed'
export type AllDayReminderInterval = 0 | 2 | 3 | 4

export type TaskDateSummary = {
  open: number
  done: number
  oneOffOpen: number
}

export type NoteStatus = 'active' | 'promoted' | 'archived' | 'dismissed'

export type PosterKey = 'frieren' | 'dandadan' | 'dungeon'

export type BubbleDock = 'free' | 'left' | 'right'

export type WidgetMode = 'bubble' | 'pet'
export type PetScale = 'sm' | 'md' | 'lg'
export type PetFacing = 'left' | 'right'
export type PetPose =
  | 'idle'
  | 'blink'
  | 'pet_head'
  | 'poke_body'
  | 'drag'
  | 'eat'
  | 'alert'
  | 'sleep'
  | 'watch_anime'
  | 'walk'
  | 'peek_left'
  | 'peek_right'

export type PetContextScene =
  | 'normal'
  | 'fullscreen'
  | 'anime'
  | 'coding'
  | 'video'
  | 'late_night'

export type PetSpriteAsset =
  | { type: 'image'; file: string; url?: string }
  | { type: 'sheet'; file: string; frames: number; fps: number; url?: string }
  | { type: 'video'; file: string; url?: string }

export type PetSkinHitBox = {
  x: number
  y: number
  w: number
  h: number
  headRatio: number
}

export type PetDialogueBucket =
  | 'tapHead'
  | 'pokeBody'
  | 'drag'
  | 'feed'
  | 'feedEmpty'
  | 'taskDone'
  | 'noteSaved'
  | 'animeWatch'
  | 'coding'
  | 'video'
  | 'lateNight'
  | 'idleChatter'
  | 'alertTask'
  | 'alertAnime'

export type PetDialoguePack = Partial<Record<PetDialogueBucket, string[]>>

export type PetSkinManifest = {
  id: string
  name: string
  subtitle: string
  tier: number
  defaultFacing: PetFacing
  hitBox: PetSkinHitBox
  avatar: string
  license: string
  author: string
  states: Partial<Record<PetPose, PetSpriteAsset>>
}

export type PetSkinSummary = {
  id: string
  name: string
  subtitle: string
  tier: number
  source: 'builtin' | 'user'
  defaultFacing: PetFacing
  hitBox: PetSkinHitBox
  avatarUrl: string
  license: string
  author: string
  hasWalkSheet: boolean
  states: Partial<Record<PetPose, PetSpriteAsset>>
}

export type PetSpeechPayload = {
  id: number
  title?: string
  sub?: string
  text: string
  speaker: string
  kind: 'chatter' | 'reaction' | 'alert'
  alertId?: string
  alertKind?: 'anime' | 'task' | 'quota'
  allDayScope?: AlertItem['allDayScope']
  isSummary?: boolean
  urgent?: boolean
  actionLabel?: string
  dismissLabel?: string
  expiresAt: number | null
}

export type PetProfile = {
  snacks: number
  totalFed: number
  totalPets: number
  affectionXp: number
  affectionLevel: number
  companionDays: number
  lastActiveWorkDate: string | null
  updatedAt: number
}

export type PetFxEvent = {
  id: number
  kind: 'heart' | 'snack' | 'spark' | 'zzz'
  label: string
}

export type PetPopupMode = 'none' | 'speech' | 'card' | 'menu'

export type PetRuntimeState = {
  widgetMode: WidgetMode
  petScale: PetScale
  petSkinId: string
  petSkins: PetSkinSummary[]
  petPatrolEnabled: boolean
  petChatterEnabled: boolean
  petContextAwareEnabled: boolean
  petDock: BubbleDock
  petDragging: boolean
  petOnTaskbar: boolean
  petPose: PetPose
  petFacing: PetFacing
  petContextScene: PetContextScene
  petSpeech: PetSpeechPayload | null
  petProfile: PetProfile
  petFx: PetFxEvent | null
}

export type AlertItem = {
  id: string
  kind: 'anime' | 'task' | 'quota'
  poster?: PosterKey
  posterUrl?: string | null
  animeId?: string
  title: string
  sub: string
  createdAt: number
  taskId?: string
  urgent?: boolean
  isSummary?: boolean
  missedCount?: number
  allDayScope?: 'single' | 'summary' | 'eve'
  allDayWorkDate?: string
}

export type BangumiCandidate = {
  subjectId: number
  title: string
  originalTitle: string
  posterUrl: string | null
  weekday: number // 0=周日..6=周六
  airTime?: string
  airDate: string
  totalEp: number
  score?: number | null
  rank?: number | null
  mode?: AnimeMode
  summary?: string
}

export type BackupInfo = {
  count: number
  lastBackupFile: string | null
}

export type BangumiSyncProgress = {
  active: boolean
  stage: string
  current: number
  total: number
  syncedItems: number
  percent: number
}

export type ReminderStateRow = {
  entityType: 'task' | 'anime' | 'allday'
  entityId: string
  snoozedUntil: number | null
  lastFiredAt: number | null
  fireCount: number
}

export type TaskItem = {
  id: string
  title: string
  kind: TaskKind
  workDate: string
  startTime: string | null
  endTime: string | null
  repeatRule: TaskRepeatRule
  urgent: boolean
  imagePath: string | null
  status: TaskStatus
  sourceNoteId: string | null
  createdAt: number
  updatedAt: number
  completedAt: number | null
}

export type UpdateTaskInput = {
  id: string
  title: string
  kind: TaskKind
  workDate: string
  startTime: string | null
  endTime: string | null
  repeatRule: TaskRepeatRule
  urgent: boolean
  imagePath: string | null
}

export type NoteItem = {
  id: string
  content: string
  url: string | null
  imagePath: string | null
  status: NoteStatus
  archivedMdPath: string | null
  promotedTaskId: string | null
  createdAt: number
  updatedAt: number
}

export type AnimeMode = 'airing' | 'backlog'
export type AnimeCollectionStatus = 'watching' | 'wish' | 'on_hold' | 'completed'

export type AnimeItem = {
  id: string
  bgmSubjectId: number | null
  title: string
  posterKey: PosterKey
  posterUrl: string | null
  mode: AnimeMode
  collectionStatus: AnimeCollectionStatus
  airDate: string
  weekday: number
  airTime: string
  subOffsetMin: number
  currentEp: number
  watchedEp: number
  totalEp: number
  score: number | null
  rank: number | null
  userRate: number | null
  pinned: boolean
  updatedAt: number
}

export type AnimeSortBy =
  | 'default'
  | 'score_desc'
  | 'score_asc'
  | 'rank_asc'
  | 'user_rate_desc'
  | 'air_date_desc'
  | 'progress_desc'
  | 'title_asc'

export type FullscreenInfo = {
  stateCode: number
  label: string
  isFullscreen: boolean
}

export type CaptureImageDraft = {
  fileName: string
  url: string
}

export type UndoAction =
  | { kind: 'restore-task'; id: string }
  | { kind: 'restore-note'; id: string }
  | { kind: 'uncomplete-task'; id: string; spawnedTaskId?: string | null }
  | { kind: 'restore-overdue'; entries: { id: string; prevWorkDate: string }[] }
  | { kind: 'unpromote-note'; noteId: string; taskId: string }
  | { kind: 'restore-anime'; item: AnimeItem }

export type ToastState = {
  id: number
  message: string
  undoAction?: UndoAction
} | null

export type AgyQuotaBucket = {
  id: string
  groupName: string
  groupShort: string
  name: string
  window: '5h' | 'weekly' | string
  windowLabel: string
  remainingFraction: number
  remainingPct: number
  resetTime: string | null
}

export type AgyQuotaState = {
  enabled: boolean
  cliPath: string
  cliAvailable: boolean
  antigravityRunning: boolean
  loading: boolean
  buckets: AgyQuotaBucket[]
  updatedAt: number | null
  lastError: string | null
  lowThresholdPct: number // 10 | 20 | 30，默认 20
  notifyLow: boolean
  notifyReset: boolean
  notifyUrgent: boolean
}

export type AppState = {
  skin: SkinId
  material: GlassMaterial
  opacity: number // 30..75
  dayBoundaryHour: number // 0..6，默认 4
  todayWorkDate: string
  quietEnabled: boolean
  quietStart: string // HH:mm
  quietEnd: string // HH:mm
  inQuietHours: boolean
  allDayReminderIntervalHours: AllDayReminderInterval
  allDayEvePreviewEnabled: boolean
  bangumiUsername: string
  hasBangumiToken: boolean
  bangumiSyncTypes: AnimeCollectionStatus[]
  bangumiSyncProgress: BangumiSyncProgress | null
  backupInfo: BackupInfo
  dataDir: string
  sideOpen: boolean
  bubbleExpanded: boolean
  bubbleDock: BubbleDock
  bubbleDragging: boolean
  muted: boolean
  captureDraft: string
  captureDraftImage: CaptureImageDraft | null
  alerts: AlertItem[]
  deferredAlerts: AlertItem[]
  pendingDelaySec: number
  lastFullscreen: FullscreenInfo
  kazumiPath: string
  hotkey: string
  hotkeyRegistered: boolean
  materialError: string | null
  windowsTransparencyEnabled: boolean
  autoLaunch: boolean
  overdueTasks: TaskItem[]
  todayTasks: TaskItem[]
  upcomingTasks: TaskItem[]
  taskDateCounts: Record<string, TaskDateSummary>
  tasksRevision: number
  notes: NoteItem[]
  archivedNotes: NoteItem[]
  revisitNote: NoteItem | null
  anime: AnimeItem[]
  toast: ToastState
  widgetMode: WidgetMode
  petScale: PetScale
  petSkinId: string
  petSkins: PetSkinSummary[]
  petPatrolEnabled: boolean
  petChatterEnabled: boolean
  petContextAwareEnabled: boolean
  petDock: BubbleDock
  petDragging: boolean
  petOnTaskbar: boolean
  petPose: PetPose
  petFacing: PetFacing
  petContextScene: PetContextScene
  petSpeech: PetSpeechPayload | null
  petProfile: PetProfile
  petFx: PetFxEvent | null
  agyQuota: AgyQuotaState
  localBridge: LocalBridgeState
  cloudSync: CloudSyncState
}

export type LocalBridgeState = {
  enabled: boolean
  port: number
  token: string
  running: boolean
  error: string | null
}

export type CloudSyncMode = 'webdav' | 'server'

export type CloudSyncState = {
  enabled: boolean
  mode: CloudSyncMode
  serverUrl: string
  token: string
  webdavUrl: string
  webdavUsername: string
  webdavPassword: string
  deviceId: string
  syncing: boolean
  lastSyncAt: number | null
  lastError: string | null
}

export interface ReminNoteApi {
  getState: () => Promise<AppState>
  onStateChange: (cb: (state: AppState) => void) => () => void
  setSkin: (skin: SkinId) => Promise<void>
  setMaterial: (material: GlassMaterial) => Promise<void>
  setOpacity: (opacity: number) => Promise<void>
  setDayBoundaryHour: (hour: number) => Promise<void>
  setQuietHours: (payload: { enabled: boolean; start: string; end: string }) => Promise<void>
  setAllDayReminderConfig: (payload: {
    intervalHours?: AllDayReminderInterval
    evePreviewEnabled?: boolean
  }) => Promise<void>
  toggleMute: () => Promise<void>
  setSideOpen: (open: boolean) => Promise<void>
  openMainWindow: (page?: string) => Promise<void>
  minimizeMainWindow: () => Promise<void>
  toggleMaximizeMainWindow: () => Promise<void>
  hideMainWindow: () => Promise<void>
  hideCapture: (draft?: string) => Promise<void>
  toggleCapture: () => Promise<void>
  setCaptureDraft: (draft: string) => Promise<void>
  pasteCaptureImage: () => Promise<CaptureImageDraft | null>
  clearCaptureImage: () => Promise<void>
  submitCapture: (payload: {
    text: string
    mode: 'task' | 'spark'
    imageFileName?: string | null
    urgent?: boolean
  }) => Promise<void>
  setBubbleIgnoreMouse: (ignore: boolean) => void
  setBubbleHover: (source: 'orb' | 'card', hovered: boolean) => void
  bubbleDragStart: () => void
  bubbleDragMove: () => void
  bubbleDragEnd: () => void
  triggerAlert: (kind: 'anime' | 'task', delaySec?: number) => Promise<void>
  resolveAlert: (
    id: string,
    action: 'primary' | 'snooze' | 'dismiss' | 'mute-today',
    snoozeMin?: number
  ) => Promise<void>
  clearAlerts: () => Promise<void>
  createTaskFromText: (
    text: string,
    defaultWorkDate?: string,
    urgent?: boolean,
    imagePath?: string | null
  ) => Promise<void>
  updateTask: (input: UpdateTaskInput) => Promise<TaskItem | null>
  pasteAttachmentImage: () => Promise<CaptureImageDraft | null>
  pickAttachmentImage: () => Promise<CaptureImageDraft | null>
  listTasksByDate: (workDate: string) => Promise<TaskItem[]>
  toggleTask: (id: string) => Promise<void>
  toggleTaskUrgent: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>
  deferTaskToToday: (id: string) => Promise<void>
  deferAllOverdueToToday: () => Promise<void>
  promoteNoteToTask: (id: string) => Promise<void>
  archiveNoteToMarkdown: (id: string) => Promise<void>
  dismissNote: (id: string) => Promise<void>
  undoToast: () => Promise<void>
  watchAnimeEp: (id: string) => Promise<void>
  searchBangumi: (keyword: string) => Promise<BangumiCandidate[]>
  fetchBangumiCalendar: () => Promise<BangumiCandidate[]>
  subscribeAnime: (candidate: BangumiCandidate) => Promise<void>
  updateAnimeSchedule: (payload: {
    id: string
    mode?: AnimeMode
    weekday?: number
    airTime?: string
    subOffsetMin?: number
    currentEp?: number
    pinned?: boolean
  }) => Promise<void>
  setAnimeCollectionStatus: (id: string, status: AnimeCollectionStatus) => Promise<void>
  removeAnime: (id: string) => Promise<void>
  saveBangumiConfig: (payload: {
    username: string
    token?: string
    clearToken?: boolean
    syncTypes?: AnimeCollectionStatus[]
  }) => Promise<void>
  syncBangumiWatching: () => Promise<{ synced: number; message: string }>
  pickKazumiPath: () => Promise<string | null>
  detectKazumiPath: () => Promise<string>
  clearKazumiPath: () => Promise<void>
  getEndpointsConfig: () => Promise<{
    bangumiApiProxyBase: string | null
    bangumiWebProxyBase: string | null
    bangumiImgProxyPrefix: string | null
    bangumiScheduleMapUrl: string | null
  }>
  saveEndpointsConfig: (payload: {
    bangumiApiProxyBase?: string | null
    bangumiWebProxyBase?: string | null
    bangumiImgProxyPrefix?: string | null
    bangumiScheduleMapUrl?: string | null
  }) => Promise<{
    bangumiApiProxyBase: string | null
    bangumiWebProxyBase: string | null
    bangumiImgProxyPrefix: string | null
    bangumiScheduleMapUrl: string | null
  }>
  runBackupNow: () => Promise<BackupInfo>
  openKazumi: (title?: string, bgmSubjectId?: number | null) => Promise<void>
  openFolder: (kind: 'data' | 'notes' | 'attachments' | 'backups' | 'pets') => Promise<void>
  openExternalUrl: (url: string) => Promise<void>
  openBangumiWeb: (path?: string) => Promise<void>
  openTransparencySettings: () => Promise<void>
  setAutoLaunch: (enabled: boolean) => Promise<void>
  checkFullscreenNow: () => Promise<FullscreenInfo>
  setWidgetMode: (mode: WidgetMode) => Promise<void>
  setPetScale: (scale: PetScale) => Promise<void>
  setPetSkin: (skinId: string) => Promise<void>
  setPetPrefs: (payload: {
    patrolEnabled?: boolean
    chatterEnabled?: boolean
    contextAwareEnabled?: boolean
  }) => Promise<void>
  reloadPetSkins: () => Promise<PetSkinSummary[]>
  petIgnoreMouse: (ignore: boolean) => void
  petHoverChange: (hovered: boolean) => void
  petDragStart: () => void
  petDragMove: () => void
  petDragEnd: () => void
  petInteract: (zone: 'head' | 'body') => Promise<void>
  petFeed: () => Promise<void>
  petOpenMenu: () => void
  petCloseMenu: () => void
  petDismissSpeech: (muteToday?: boolean, keepAlert?: boolean) => Promise<void>
  petSpeechAction: () => Promise<void>
  petSnapToTaskbar: () => Promise<void>
  petToggleDock: () => Promise<void>
  refreshAgyQuota: () => Promise<AgyQuotaState>
  setAgyQuotaPrefs: (payload: {
    enabled?: boolean
    lowThresholdPct?: number
    notifyLow?: boolean
    notifyReset?: boolean
    notifyUrgent?: boolean
  }) => Promise<AgyQuotaState>
  pickAgyCliPath: () => Promise<string | null>
  detectAgyCliPath: () => Promise<string>
  setLocalBridgeConfig: (payload: { enabled?: boolean; port?: number }) => Promise<LocalBridgeState>
  regenerateLocalBridgeToken: () => Promise<LocalBridgeState>
  setCloudSyncConfig: (payload: {
    enabled?: boolean
    mode?: CloudSyncMode
    serverUrl?: string
    token?: string
    webdavUrl?: string
    webdavUsername?: string
    webdavPassword?: string
  }) => Promise<CloudSyncState>
  runCloudSyncNow: () => Promise<CloudSyncState>
  getCloudSyncPairingCode: () => Promise<string>
  startWindowDrag?: () => void
  onChime: (cb: (urgent?: boolean) => void) => () => void
  onMainPage: (cb: (page: string) => void) => () => void
  onCaptureFocus: (cb: () => void) => () => void
}
