import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { CandidateSortBy } from '@shared/anime'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeSortBy,
  AppState,
  BangumiCandidate,
  CaptureImageDraft,
  TaskItem
} from '@shared/types'
import type { AnimeTabId, PageId, SettingsSection } from './constants'

export type MainScheduleTabProps = {
  state: AppState
  setPage: Dispatch<SetStateAction<PageId>>
  selectedDate: string
  setSelectedDate: Dispatch<SetStateAction<string>>
  calendarOpen: boolean
  setCalendarOpen: Dispatch<SetStateAction<boolean>>
  calendarMonth: string
  setCalendarMonth: Dispatch<SetStateAction<string>>
  calendarRef: RefObject<HTMLDivElement | null>
  taskInput: string
  setTaskInput: Dispatch<SetStateAction<string>>
  taskUrgent: boolean
  setTaskUrgent: Dispatch<SetStateAction<boolean>>
  taskDraftImage: CaptureImageDraft | null
  setTaskDraftImage: Dispatch<SetStateAction<CaptureImageDraft | null>>
  setPreviewImageUrl: Dispatch<SetStateAction<string | null>>
  showRepeatJumpDates: boolean
  setShowRepeatJumpDates: Dispatch<SetStateAction<boolean>>
  todayAiringAnime: { item: AnimeItem; slot: { displayHint: string; readyTime: string } }[]
  handleLoadCalendar: () => Promise<void>
  isViewingToday: boolean
  isViewingPast: boolean
  monthCalendarDates: string[]
  monthOneOffDates: [string, { open: number; oneOffOpen: number }][]
  parsedTaskInput: ReturnType<typeof import('@shared/nlp').parseCaptureInput>
  weekDates: string[]
  quickJumpDates: [string, { open: number; oneOffOpen: number }][]
  repeatOnlyJumpDates: [string, { open: number; oneOffOpen: number }][]
  activeDayTasks: TaskItem[]
  dayTimeline: TaskItem[]
  dayAnytime: TaskItem[]
  activeDayOpenCount: number
  activeDayDoneCount: number
  submitTaskInput: () => void
  handleTaskPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void
  handleTaskAttachImage: () => void
}

export type MainSparksTabProps = {
  state: AppState
  sparkInput: string
  setSparkInput: Dispatch<SetStateAction<string>>
  setPreviewImageUrl: Dispatch<SetStateAction<string | null>>
  submitSparkInput: () => void
  handleSparkPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void
}

export type MainAnimeTabProps = {
  state: AppState
  setPage: Dispatch<SetStateAction<PageId>>
  setSettingsSection: Dispatch<SetStateAction<SettingsSection>>
  bgmQuery: string
  setBgmQuery: Dispatch<SetStateAction<string>>
  bgmMode: 'none' | 'search' | 'calendar'
  setBgmMode: Dispatch<SetStateAction<'none' | 'search' | 'calendar'>>
  setBgmResults: Dispatch<SetStateAction<BangumiCandidate[]>>
  bgmLoading: boolean
  calendarDay: number | 'all'
  setCalendarDay: Dispatch<SetStateAction<number | 'all'>>
  bgmSortBy: CandidateSortBy
  setBgmSortBy: Dispatch<SetStateAction<CandidateSortBy>>
  bgmSyncing: boolean
  selectedAnimeTab: AnimeTabId | null
  setSelectedAnimeTab: Dispatch<SetStateAction<AnimeTabId | null>>
  effectiveAnimeTab: AnimeTabId
  localAnimeFilter: string
  setLocalAnimeFilter: Dispatch<SetStateAction<string>>
  animeSortBy: AnimeSortBy
  setAnimeSortBy: Dispatch<SetStateAction<AnimeSortBy>>
  setAnimeLimit: Dispatch<SetStateAction<number>>
  airingAnime: AnimeItem[]
  backlogAnime: AnimeItem[]
  wishAnime: AnimeItem[]
  onHoldAnime: AnimeItem[]
  completedAnime: AnimeItem[]
  activeTabList: AnimeItem[]
  visibleAnime: AnimeItem[]
  hiddenAnimeCount: number
  visibleBgmResults: BangumiCandidate[]
  subscribedSubjectIds: Set<number>
  renderAnimeTitle: (title: string, subjectId: number | null) => React.JSX.Element
  renderScoreBadges: (score: number | null | undefined, rank?: number | null, userRate?: number | null) => React.JSX.Element | null
  renderAnimeCard: (a: AnimeItem) => React.JSX.Element
  handleSearchBangumi: () => Promise<void>
  handleLoadCalendar: () => Promise<void>
  handleSyncWatching: () => Promise<void>
}

export type SettingsSubPanelsProps = {
  state: AppState
  settingsSection: SettingsSection
  bgmUserInput: string
  setBgmUserInput: Dispatch<SetStateAction<string>>
  bgmTokenInput: string
  setBgmTokenInput: Dispatch<SetStateAction<string>>
  bgmSyncing: boolean
  bgmConfigHint: string | null
  setBgmConfigHint: Dispatch<SetStateAction<string | null>>
  desktopProxyExpanded: boolean
  setDesktopProxyExpanded: Dispatch<SetStateAction<boolean>>
  proxyApiDraft: string
  setProxyApiDraft: Dispatch<SetStateAction<string>>
  proxyWebDraft: string
  setProxyWebDraft: Dispatch<SetStateAction<string>>
  proxyImgDraft: string
  setProxyImgDraft: Dispatch<SetStateAction<string>>
  proxyMapDraft: string
  setProxyMapDraft: Dispatch<SetStateAction<string>>
  hasDesktopProxy: boolean
  setHasDesktopProxy: Dispatch<SetStateAction<boolean>>
  showBridgeToken: boolean
  setShowBridgeToken: Dispatch<SetStateAction<boolean>>
  bridgePortDraft: string
  setBridgePortDraft: Dispatch<SetStateAction<string>>
  bridgeCopied: boolean
  setBridgeCopied: Dispatch<SetStateAction<boolean>>
  bridgeExpanded: boolean
  setBridgeExpanded: Dispatch<SetStateAction<boolean>>
  toggleSyncType: (status: AnimeCollectionStatus) => void
  handleSyncWatching: () => Promise<void>
}

export type MainSettingsTabProps = SettingsSubPanelsProps & {
  setSettingsSection: Dispatch<SetStateAction<SettingsSection>>
  syncUrlDraft: string
  setSyncUrlDraft: Dispatch<SetStateAction<string>>
  syncTokenDraft: string
  setSyncTokenDraft: Dispatch<SetStateAction<string>>
  webdavUrlDraft: string
  setWebdavUrlDraft: Dispatch<SetStateAction<string>>
  webdavUserDraft: string
  setWebdavUserDraft: Dispatch<SetStateAction<string>>
  webdavPassDraft: string
  setWebdavPassDraft: Dispatch<SetStateAction<string>>
  showSyncToken: boolean
  setShowSyncToken: Dispatch<SetStateAction<boolean>>
  syncPairCopied: boolean
  setSyncPairCopied: Dispatch<SetStateAction<boolean>>
  showDebugTools: boolean
  setShowDebugTools: Dispatch<SetStateAction<boolean>>
  devToolsUnlocked: boolean
  setDevToolsUnlocked: Dispatch<SetStateAction<boolean>>
  extensionsExpanded: boolean
  setExtensionsExpanded: Dispatch<SetStateAction<boolean>>
  devTapRef: RefObject<{ count: number; ts: number }>
}
