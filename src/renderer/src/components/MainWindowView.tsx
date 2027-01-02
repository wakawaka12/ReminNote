import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays,
  ExternalLink,
  Lightbulb,
  Maximize2,
  Minus,
  Pin,
  Settings,
  Star,
  Trash2,
  Tv,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import {
  computeSubReadySlot,
  selectTodayAiringAnime,
  sortAnimeList,
  sortBangumiCandidates,
  type CandidateSortBy
} from '@shared/anime'
import {
  compareTasksByLogicalTime,
  formatWorkDateLabel,
  getMonthCalendarDates,
  getWeekDates
} from '@shared/date'
import { parseCaptureInput } from '@shared/nlp'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeSortBy,
  AppState,
  BangumiCandidate,
  CaptureImageDraft,
  TaskItem
} from '@shared/types'
import { GlassSelect, GlassTimePicker } from './GlassControls'
import { AnimePoster } from './posters'
import {
  ANIME_PAGE_SIZE,
  SUB_OFFSET_OPTIONS,
  WEEKDAY_NAMES,
  type AnimeTabId,
  type PageId,
  type SettingsSection
} from './main/constants'
import { MainAnimeTab } from './main/MainAnimeTab'
import { MainScheduleTab } from './main/MainScheduleTab'
import { MainSettingsTab } from './main/MainSettingsTab'
import { MainSparksTab } from './main/MainSparksTab'

export function MainWindowView({ state }: { state: AppState }): React.JSX.Element {
  const [page, setPage] = useState<PageId>('schedule')
  const [selectedDate, setSelectedDate] = useState<string>(state.todayWorkDate)
  const [selectedDateTasks, setSelectedDateTasks] = useState<TaskItem[]>([])
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState<string>(state.todayWorkDate.slice(0, 7))
  const calendarRef = useRef<HTMLDivElement>(null)
  const prevTodayRef = useRef(state.todayWorkDate)
  const [taskInput, setTaskInput] = useState('')
  const [taskUrgent, setTaskUrgent] = useState(false)
  const [taskDraftImage, setTaskDraftImage] = useState<CaptureImageDraft | null>(null)
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
  const [sparkInput, setSparkInput] = useState('')
  const [bgmQuery, setBgmQuery] = useState('')
  const [bgmMode, setBgmMode] = useState<'none' | 'search' | 'calendar'>('none')
  const [bgmResults, setBgmResults] = useState<BangumiCandidate[]>([])
  const [bgmLoading, setBgmLoading] = useState(false)
  const [calendarDay, setCalendarDay] = useState<number | 'all'>(new Date().getDay())
  const [bgmSortBy, setBgmSortBy] = useState<CandidateSortBy>('default')
  const [bgmUserInput, setBgmUserInput] = useState(state.bangumiUsername)
  const [bgmTokenInput, setBgmTokenInput] = useState('')
  const [bgmSyncing, setBgmSyncing] = useState(false)
  const [desktopProxyExpanded, setDesktopProxyExpanded] = useState(false)
  const [proxyApiDraft, setProxyApiDraft] = useState('')
  const [proxyWebDraft, setProxyWebDraft] = useState('')
  const [proxyImgDraft, setProxyImgDraft] = useState('')
  const [proxyMapDraft, setProxyMapDraft] = useState('')
  const [hasDesktopProxy, setHasDesktopProxy] = useState(false)

  useEffect(() => {
    void window.reminnote.getEndpointsConfig().then((cfg) => {
      setProxyApiDraft(cfg.bangumiApiProxyBase || '')
      setProxyWebDraft(cfg.bangumiWebProxyBase || '')
      setProxyImgDraft(cfg.bangumiImgProxyPrefix || '')
      setProxyMapDraft(cfg.bangumiScheduleMapUrl || '')
      setHasDesktopProxy(
        Boolean(
          cfg.bangumiApiProxyBase ||
            cfg.bangumiWebProxyBase ||
            cfg.bangumiImgProxyPrefix ||
            cfg.bangumiScheduleMapUrl
        )
      )
    })
  }, [])
  const [showBridgeToken, setShowBridgeToken] = useState(false)
  const [bridgePortDraft, setBridgePortDraft] = useState(String(state.localBridge.port))
  const [bridgeCopied, setBridgeCopied] = useState(false)
  const [syncUrlDraft, setSyncUrlDraft] = useState(state.cloudSync.serverUrl)
  const [syncTokenDraft, setSyncTokenDraft] = useState(state.cloudSync.token)
  const [webdavUrlDraft, setWebdavUrlDraft] = useState(state.cloudSync.webdavUrl)
  const [webdavUserDraft, setWebdavUserDraft] = useState(state.cloudSync.webdavUsername)
  const [webdavPassDraft, setWebdavPassDraft] = useState(state.cloudSync.webdavPassword)
  const [showSyncToken, setShowSyncToken] = useState(false)
  const [syncPairCopied, setSyncPairCopied] = useState(false)
  useEffect(() => {
    setSyncUrlDraft(state.cloudSync.serverUrl)
  }, [state.cloudSync.serverUrl])
  useEffect(() => {
    setSyncTokenDraft(state.cloudSync.token)
  }, [state.cloudSync.token])
  useEffect(() => {
    setWebdavUrlDraft(state.cloudSync.webdavUrl)
  }, [state.cloudSync.webdavUrl])
  useEffect(() => {
    setWebdavUserDraft(state.cloudSync.webdavUsername)
  }, [state.cloudSync.webdavUsername])
  useEffect(() => {
    setWebdavPassDraft(state.cloudSync.webdavPassword)
  }, [state.cloudSync.webdavPassword])
  const [bgmConfigHint, setBgmConfigHint] = useState<string | null>(null)
  const [showDebugTools, setShowDebugTools] = useState(false)
  const [devToolsUnlocked, setDevToolsUnlocked] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('root')
  const [extensionsExpanded, setExtensionsExpanded] = useState(false)
  const [bridgeExpanded, setBridgeExpanded] = useState(false)
  const [showRepeatJumpDates, setShowRepeatJumpDates] = useState(false)
  const devTapRef = useRef({ count: 0, ts: 0 })
  const [selectedAnimeTab, setSelectedAnimeTab] = useState<AnimeTabId | null>(null)
  const [localAnimeFilter, setLocalAnimeFilter] = useState('')
  const [animeSortBy, setAnimeSortBy] = useState<AnimeSortBy>('default')
  const [animeLimit, setAnimeLimit] = useState(ANIME_PAGE_SIZE)

  const airingAnime = useMemo(
    () => state.anime.filter((a) => a.collectionStatus === 'watching' && a.mode === 'airing'),
    [state.anime]
  )
  const todayAiringAnime = useMemo(
    () =>
      selectTodayAiringAnime(state.anime, state.todayWorkDate, state.dayBoundaryHour).map((item) => ({
        item,
        slot: computeSubReadySlot(item.weekday, item.airTime, item.subOffsetMin)
      })),
    [state.anime, state.todayWorkDate, state.dayBoundaryHour]
  )
  const backlogAnime = useMemo(
    () => state.anime.filter((a) => a.collectionStatus === 'watching' && a.mode === 'backlog'),
    [state.anime]
  )
  const wishAnime = useMemo(
    () => state.anime.filter((a) => a.collectionStatus === 'wish'),
    [state.anime]
  )
  const onHoldAnime = useMemo(
    () => state.anime.filter((a) => a.collectionStatus === 'on_hold'),
    [state.anime]
  )
  const completedAnime = useMemo(
    () => state.anime.filter((a) => a.collectionStatus === 'completed'),
    [state.anime]
  )

  const effectiveAnimeTab: AnimeTabId =
    selectedAnimeTab ??
    (airingAnime.length > 0
      ? 'airing'
      : backlogAnime.length > 0
        ? 'backlog'
        : wishAnime.length > 0
          ? 'wish'
          : onHoldAnime.length > 0
            ? 'on_hold'
            : completedAnime.length > 0
              ? 'completed'
              : 'airing')

  const activeTabList = useMemo(() => {
    const raw =
      effectiveAnimeTab === 'airing'
        ? airingAnime
        : effectiveAnimeTab === 'backlog'
          ? backlogAnime
          : effectiveAnimeTab === 'wish'
            ? wishAnime
            : effectiveAnimeTab === 'on_hold'
              ? onHoldAnime
              : completedAnime
    const q = localAnimeFilter.trim().toLowerCase()
    const filtered = q ? raw.filter((a) => a.title.toLowerCase().includes(q)) : raw
    return sortAnimeList(filtered, animeSortBy)
  }, [
    effectiveAnimeTab,
    airingAnime,
    backlogAnime,
    wishAnime,
    onHoldAnime,
    completedAnime,
    localAnimeFilter,
    animeSortBy
  ])

  const visibleAnime = activeTabList.slice(0, animeLimit)
  const hiddenAnimeCount = Math.max(0, activeTabList.length - visibleAnime.length)

  const toggleSyncType = (status: AnimeCollectionStatus): void => {
    const has = state.bangumiSyncTypes.includes(status)
    const next = has
      ? state.bangumiSyncTypes.filter((s) => s !== status)
      : [...state.bangumiSyncTypes, status]
    if (next.length === 0) return
    void window.reminnote.saveBangumiConfig({ username: bgmUserInput, syncTypes: next })
  }

  const renderAnimeTitle = (title: string, subjectId: number | null): React.JSX.Element => {
    if (!subjectId) {
      return <div className="text-[13px] font-semibold truncate">{title}</div>
    }
    return (
      <button
        type="button"
        onClick={() => void window.reminnote.openBangumiWeb(`/subject/${subjectId}`)}
        className="group inline-flex items-center gap-1 max-w-full text-left text-[13px] font-semibold cursor-pointer hover:underline"
        data-tip="在 Bangumi 查看条目（优先官方，打不开自动切反代）"
      >
        <span className="truncate">{title}</span>
        <ExternalLink size={11} strokeWidth={1.75} className="shrink-0 opacity-50 group-hover:opacity-100" />
      </button>
    )
  }

  const visibleBgmResults = useMemo(() => {
    const filtered = bgmResults.filter(
      (c) => bgmMode === 'search' || calendarDay === 'all' || c.weekday === calendarDay
    )
    return sortBangumiCandidates(filtered, bgmSortBy)
  }, [bgmResults, bgmMode, calendarDay, bgmSortBy])

  const renderScoreBadges = (
    score: number | null | undefined,
    rank?: number | null,
    userRate?: number | null
  ): React.JSX.Element | null => {
    const hasScore = typeof score === 'number' && Number.isFinite(score) && score > 0
    const hasRank = typeof rank === 'number' && Number.isFinite(rank) && rank > 0
    const hasRate = typeof userRate === 'number' && Number.isFinite(userRate) && userRate > 0
    if (!hasScore && !hasRank && !hasRate) return null
    return (
      <span className="inline-flex items-center gap-1 shrink-0 tabular">
        {hasScore && (
          <span
            className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold"
            style={{ background: 'var(--score-bg)', color: 'var(--score-text)' }}
            data-tip="Bangumi 综合评分"
          >
            <Star size={9} strokeWidth={2.2} fill="currentColor" />
            {score.toFixed(1)}
          </span>
        )}
        {hasRank && (
          <span
            className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold border"
            style={{
              background: 'var(--ctrl-bg)',
              color: 'var(--text-sub)',
              borderColor: 'var(--card-border)'
            }}
            data-tip="Bangumi 站内排名"
          >
            #{rank}
          </span>
        )}
        {hasRate && (
          <span
            className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold"
            style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
            data-tip="我的 Bangumi 评分"
          >
            我 {userRate}
          </span>
        )}
      </span>
    )
  }

  const renderAnimeCard = (a: AnimeItem): React.JSX.Element => {
    const pct = a.totalEp > 0 ? Math.min(100, Math.round((a.watchedEp / a.totalEp) * 100)) : 0

    // 看过：紧凑双列归档卡
    if (a.collectionStatus === 'completed') {
      return (
        <div key={a.id} className="glass-card bar-left bar-spark p-2.5 pl-3 flex items-center gap-3">
          <AnimePoster id={a.posterKey} posterUrl={a.posterUrl} width={42} height={56} />
          <div className="min-w-0 flex-1 space-y-1">
            {renderAnimeTitle(a.title, a.bgmSubjectId)}
            <div className="flex flex-wrap items-center gap-1.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>
              <span>已看 {a.watchedEp}/{a.totalEp}</span>
              {renderScoreBadges(a.score, a.rank, a.userRate)}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'watching')}
                className="ctrl-btn px-2 py-0.5 text-xs font-semibold"
              >
                重温
              </button>
              <button
                type="button"
                onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                className="ctrl-btn px-2 py-0.5 text-xs font-semibold"
              >
                {state.kazumiPath ? 'Kazumi' : '看番'}
              </button>
            </div>
          </div>
        </div>
      )
    }

    // 想看 / 搁置：简洁操作卡，不触发熟肉提醒
    if (a.collectionStatus === 'wish' || a.collectionStatus === 'on_hold') {
      const isWish = a.collectionStatus === 'wish'
      const meta = isWish
        ? `${a.airDate ? `开播 ${a.airDate} · ` : ''}共 ${a.totalEp} 集`
        : `已看 ${a.watchedEp}/${a.totalEp}`
      return (
        <div key={a.id} className="glass-card bar-left bar-task p-3 pl-4 flex items-center gap-3">
          <AnimePoster id={a.posterKey} posterUrl={a.posterUrl} width={48} height={64} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {renderAnimeTitle(a.title, a.bgmSubjectId)}
                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  <span>{meta}</span>
                  {renderScoreBadges(a.score, a.rank, a.userRate)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void window.reminnote.removeAnime(a.id)}
                className="ctrl-btn w-7 h-7 flex items-center justify-center shrink-0"
                data-tip="取消订阅（5 秒内可撤销）"
              aria-label="取消订阅"
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'watching')}
                className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
              >
                {isWish ? '开始看' : '恢复在看'}
              </button>
              {!isWish && (
                <button
                  type="button"
                  onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'completed')}
                  className="ctrl-btn px-2.5 py-1 font-semibold"
                >
                  标为看过
                </button>
              )}
              <button
                type="button"
                onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                className="ctrl-btn px-2.5 py-1 font-semibold ml-auto"
              >
                {state.kazumiPath ? '用 Kazumi 打开' : '看番'}
              </button>
            </div>
          </div>
        </div>
      )
    }

    const isBacklog = a.mode === 'backlog'
    const slot = computeSubReadySlot(a.weekday, a.airTime, a.subOffsetMin)

    return (
      <div
        key={a.id}
        className={`glass-card bar-left ${isBacklog ? 'bar-spark' : 'bar-anime'} p-3 pl-4 flex items-start gap-3`}
      >
        <AnimePoster id={a.posterKey} posterUrl={a.posterUrl} width={54} height={72} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {renderAnimeTitle(a.title, a.bgmSubjectId)}
              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular mt-0.5" style={{ color: 'var(--text-muted)' }}>
                <span>
                  {isBacklog
                    ? `已完结 · 已看 ${a.watchedEp}/${a.totalEp}`
                    : `${slot.displayHint} · 第 ${a.currentEp} 集 · 已看 ${a.watchedEp}/${a.totalEp}`}
                </span>
                {renderScoreBadges(a.score, a.rank, a.userRate)}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void window.reminnote.updateAnimeSchedule({ id: a.id, pinned: !a.pinned })
                }
                className={`h-7 px-2 rounded-[7px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  a.pinned ? '' : 'ctrl-btn'
                }`}
                style={
                  a.pinned
                    ? { background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }
                    : undefined
                }
                data-tip={a.pinned ? '取消置顶' : '置顶到侧边小窗与气泡'}
                aria-label={a.pinned ? '取消置顶' : '置顶到侧边小窗与气泡'}
              >
                <Pin size={12} strokeWidth={1.75} />
                {a.pinned ? '已置顶' : '置顶'}
              </button>
              <button
                type="button"
                onClick={() => void window.reminnote.removeAnime(a.id)}
                className="ctrl-btn w-7 h-7 flex items-center justify-center shrink-0"
                data-tip="取消订阅（5 秒内可撤销）"
                aria-label="取消订阅"
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {isBacklog ? (
            <div className="space-y-2">
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: 'var(--ctrl-bg)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${pct}%`, background: 'var(--accent-spark)' }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    void window.reminnote.updateAnimeSchedule({ id: a.id, mode: 'airing' })
                  }
                  className="ctrl-btn px-2 py-1 font-semibold"
                >
                  设为连载
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'completed')}
                  className="ctrl-btn px-2 py-1 font-semibold"
                >
                  标为看过
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'on_hold')}
                  className="ctrl-btn px-2 py-1 font-semibold"
                >
                  搁置
                </button>
                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                    className="ctrl-btn px-2.5 py-1 font-semibold"
                  >
                    {state.kazumiPath ? '用 Kazumi 打开' : '看番'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.reminnote.watchAnimeEp(a.id)}
                    className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                    style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
                  >
                    {state.hasBangumiToken && a.bgmSubjectId ? '已看 +1 · 同步' : '已看 +1'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <GlassSelect
                value={a.weekday}
                options={WEEKDAY_NAMES.map((name, idx) => ({ value: idx, label: name }))}
                onChange={(weekday) =>
                  void window.reminnote.updateAnimeSchedule({
                    id: a.id,
                    weekday
                  })
                }
                tip="播出星期"
                minWidth={68}
              />
              <GlassTimePicker
                value={
                  /^\d{2}:\d{2}$/.test(a.airTime) && Number(a.airTime.slice(0, 2)) < 24
                    ? a.airTime
                    : '00:00'
                }
                onChange={(airTime) =>
                  void window.reminnote.updateAnimeSchedule({
                    id: a.id,
                    airTime
                  })
                }
                tip="播出时间"
              />
              <GlassSelect
                value={a.subOffsetMin}
                options={SUB_OFFSET_OPTIONS.map((min) => ({
                  value: min,
                  label: `熟肉 +${min}m`
                }))}
                onChange={(subOffsetMin) =>
                  void window.reminnote.updateAnimeSchedule({
                    id: a.id,
                    subOffsetMin
                  })
                }
                tip="熟肉延迟偏移"
                minWidth={96}
              />
              <button
                type="button"
                onClick={() =>
                  void window.reminnote.updateAnimeSchedule({ id: a.id, mode: 'backlog' })
                }
                className="ctrl-btn px-2 py-1 font-semibold"
              >
                移入老番
              </button>
              <button
                type="button"
                onClick={() => void window.reminnote.setAnimeCollectionStatus(a.id, 'on_hold')}
                className="ctrl-btn px-2 py-1 font-semibold"
              >
                搁置
              </button>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                  className="ctrl-btn px-2.5 py-1 font-semibold"
                >
                  {state.kazumiPath ? '用 Kazumi 打开' : '看番'}
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.watchAnimeEp(a.id)}
                  className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                  style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                >
                  {state.hasBangumiToken && a.bgmSubjectId ? '已看 +1 · 同步' : '已看 +1'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  useEffect(() => {
    setBgmUserInput(state.bangumiUsername)
  }, [state.bangumiUsername])

  const subscribedSubjectIds = useMemo(
    () => new Set(state.anime.map((a) => a.bgmSubjectId).filter((v): v is number => v !== null)),
    [state.anime]
  )

  const handleSearchBangumi = async (): Promise<void> => {
    const clean = bgmQuery.trim()
    if (!clean) return
    setBgmLoading(true)
    setBgmMode('search')
    try {
      const list = await window.reminnote.searchBangumi(clean)
      setBgmResults(list)
    } finally {
      setBgmLoading(false)
    }
  }

  const handleLoadCalendar = async (): Promise<void> => {
    setBgmLoading(true)
    setBgmMode('calendar')
    try {
      const list = await window.reminnote.fetchBangumiCalendar()
      setBgmResults(list)
    } finally {
      setBgmLoading(false)
    }
  }

  const handleSyncWatching = async (): Promise<void> => {
    if (!state.bangumiUsername.trim() && !state.hasBangumiToken) {
      setBgmConfigHint('请先填写用户名或 Token 并保存')
      setPage('settings')
      setSettingsSection('bangumi')
      return
    }
    setBgmConfigHint(null)
    setBgmSyncing(true)
    try {
      await window.reminnote.syncBangumiWatching()
    } finally {
      setBgmSyncing(false)
    }
  }

  useEffect(() => {
    return window.reminnote.onMainPage((p) => {
      if (['schedule', 'sparks', 'anime', 'settings'].includes(p)) {
        setPage(p as PageId)
      }
    })
  }, [])

  // 跨逻辑日（默认凌晨 04:00）时，如果当前停留在原来的「今天」，自动滚动到新的一天
  useEffect(() => {
    if (state.todayWorkDate !== prevTodayRef.current) {
      if (selectedDate === prevTodayRef.current) {
        setSelectedDate(state.todayWorkDate)
      }
      prevTodayRef.current = state.todayWorkDate
    }
  }, [state.todayWorkDate, selectedDate])

  const isViewingToday = selectedDate === state.todayWorkDate
  const isViewingPast = selectedDate < state.todayWorkDate

  useEffect(() => {
    setCalendarMonth(selectedDate.slice(0, 7))
  }, [selectedDate])

  useEffect(() => {
    if (selectedDate === state.todayWorkDate) return
    let cancelled = false
    void window.reminnote.listTasksByDate(selectedDate).then((list) => {
      if (!cancelled) setSelectedDateTasks(list)
    })
    return () => {
      cancelled = true
    }
  }, [selectedDate, state.todayWorkDate, state.tasksRevision])

  useEffect(() => {
    if (!calendarOpen) return
    const handleOutside = (e: MouseEvent): void => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCalendarOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [calendarOpen])

  const monthCalendarDates = useMemo(
    () => getMonthCalendarDates(calendarMonth),
    [calendarMonth]
  )

  const monthOneOffDates = useMemo(
    () =>
      Object.entries(state.taskDateCounts)
        .filter(([date, summary]) => date.startsWith(calendarMonth) && summary.oneOffOpen > 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    [state.taskDateCounts, calendarMonth]
  )

  const parsedTaskInput = useMemo(
    () => parseCaptureInput(taskInput, new Date(), state.dayBoundaryHour, selectedDate),
    [taskInput, state.dayBoundaryHour, selectedDate]
  )

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate])

  const quickJumpDates = useMemo(() => {
    const inWeek = new Set(weekDates)
    const entries = Object.entries(state.taskDateCounts).filter(
      ([date, summary]) => !inWeek.has(date) && summary.oneOffOpen > 0
    )
    const upcoming = entries
      .filter(([d]) => d >= state.todayWorkDate)
      .sort(([a], [b]) => a.localeCompare(b))
    const past = entries
      .filter(([d]) => d < state.todayWorkDate)
      .sort(([a], [b]) => b.localeCompare(a))
    return [...upcoming, ...past].slice(0, 6)
  }, [state.taskDateCounts, state.todayWorkDate, weekDates])

  const repeatOnlyJumpDates = useMemo(() => {
    const inWeek = new Set(weekDates)
    const entries = Object.entries(state.taskDateCounts).filter(
      ([date, summary]) => !inWeek.has(date) && summary.oneOffOpen === 0 && summary.open > 0
    )
    const upcoming = entries
      .filter(([d]) => d >= state.todayWorkDate)
      .sort(([a], [b]) => a.localeCompare(b))
    const past = entries
      .filter(([d]) => d < state.todayWorkDate)
      .sort(([a], [b]) => b.localeCompare(a))
    return [...upcoming, ...past].slice(0, 8)
  }, [state.taskDateCounts, state.todayWorkDate, weekDates])

  const activeDayTasks = isViewingToday ? state.todayTasks : selectedDateTasks
  const dayTimeline = activeDayTasks
    .filter((t) => t.kind !== 'anytime')
    .slice()
    .sort((a, b) => compareTasksByLogicalTime(a, b, state.dayBoundaryHour))
  const dayAnytime = activeDayTasks.filter((t) => t.kind === 'anytime')
  const activeDayOpenCount = activeDayTasks.filter((t) => t.status === 'open').length
  const activeDayDoneCount = activeDayTasks.filter((t) => t.status === 'done').length

  const navItems: { id: PageId; label: string; icon: React.JSX.Element }[] = [
    { id: 'schedule', label: '日程', icon: <CalendarDays size={16} strokeWidth={1.75} /> },
    { id: 'sparks', label: '灵感箱', icon: <Lightbulb size={16} strokeWidth={1.75} /> },
    { id: 'anime', label: '追番雷达', icon: <Tv size={16} strokeWidth={1.75} /> },
    { id: 'settings', label: '设置', icon: <Settings size={16} strokeWidth={1.75} /> }
  ]

  const submitTaskInput = (): void => {
    if (!taskInput.trim() && !taskDraftImage) return
    void window.reminnote.createTaskFromText(
      taskInput,
      selectedDate,
      taskUrgent,
      taskDraftImage?.fileName ?? null
    )
    setTaskInput('')
    setTaskUrgent(false)
    setTaskDraftImage(null)
  }

  const handleTaskPaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    const items = Array.from(e.clipboardData.items)
    if (items.some((item) => item.type.startsWith('image/'))) {
      e.preventDefault()
      void window.reminnote.pasteAttachmentImage().then((res) => {
        if (res) setTaskDraftImage(res)
      })
    }
  }

  const handleTaskAttachImage = (): void => {
    void (async () => {
      const pasted = await window.reminnote.pasteAttachmentImage()
      if (pasted) {
        setTaskDraftImage(pasted)
        return
      }
      const picked = await window.reminnote.pickAttachmentImage()
      if (picked) {
        setTaskDraftImage(picked)
      }
    })()
  }

  useEffect(() => {
    if (!previewImageUrl) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPreviewImageUrl(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previewImageUrl])

  const submitSparkInput = (): void => {
    if (!sparkInput.trim() && !state.captureDraftImage) return
    void window.reminnote.submitCapture({
      text: sparkInput,
      mode: 'spark',
      imageFileName: state.captureDraftImage?.fileName ?? null
    })
    setSparkInput('')
  }

  const handleSparkPaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    const items = Array.from(e.clipboardData.items)
    if (items.some((item) => item.type.startsWith('image/'))) {
      e.preventDefault()
      void window.reminnote.pasteCaptureImage()
    }
  }

  return (
    <div
      className={`w-full h-full flex flex-col overflow-hidden native-glass-tint ${
        state.material === 'none' ? 'glass-surface' : ''
      }`}
    >
      {/* 40px 无框拖拽标题栏 */}
      <header
        className="h-10 px-4 flex items-center justify-between border-b shrink-0 app-drag"
        style={{ borderColor: 'var(--glass-border)' }}
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--accent-task)' }} />
          <span>ReminNote</span>
          <span className="text-xs font-normal tabular" style={{ color: 'var(--text-muted)' }}>
            {formatWorkDateLabel(state.todayWorkDate)}
          </span>
        </div>
        <div className="flex items-center gap-1 app-no-drag">
          <button
            type="button"
            onClick={() => void window.reminnote.toggleMute()}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip="切换提示音"
            aria-label="切换提示音"
          >
            {state.muted ? <VolumeX size={14} strokeWidth={1.75} /> : <Volume2 size={14} strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            onClick={() => void window.reminnote.minimizeMainWindow()}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip="最小化"
            aria-label="最小化"
          >
            <Minus size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => void window.reminnote.toggleMaximizeMainWindow()}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip="最大化 / 还原"
            aria-label="最大化或还原窗口"
          >
            <Maximize2 size={12} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => void window.reminnote.hideMainWindow()}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip="隐藏到托盘"
            aria-label="隐藏到托盘"
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* 左侧 4 页极简导航 */}
        <nav
          aria-label="主导航"
          className="w-[196px] shrink-0 p-3 border-r flex flex-col justify-between"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <div className="space-y-1">
            {navItems.map((item) => {
              const active = page === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setPage(item.id)
                    if (item.id === 'settings') setSettingsSection('root')
                  }}
                  className="w-full h-9 px-3 rounded-[8px] flex items-center gap-2.5 text-[13px] cursor-pointer transition-colors"
                  style={{
                    background: active ? 'rgba(var(--item-rgb), var(--item-alpha))' : 'transparent',
                    color: active ? 'var(--text-main)' : 'var(--text-sub)',
                    fontWeight: active ? 600 : 400
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              )
            })}
          </div>
          <div
            className="text-xs tabular pt-2 border-t"
            style={{ borderColor: 'var(--glass-border)', color: 'var(--text-muted)' }}
          >
            换日 {String(state.dayBoundaryHour).padStart(2, '0')}:00 · {state.hotkey}{' '}
            {state.hotkeyRegistered ? '✓' : '未注册'}
          </div>
        </nav>

        {/* 右侧内容区 */}
        <main className="flex-1 p-5 lg:p-6 overflow-y-auto soft-scroll relative">
          {page === 'schedule' && (
            <MainScheduleTab
              state={state}
              setPage={setPage}
              selectedDate={selectedDate}
              setSelectedDate={setSelectedDate}
              calendarOpen={calendarOpen}
              setCalendarOpen={setCalendarOpen}
              calendarMonth={calendarMonth}
              setCalendarMonth={setCalendarMonth}
              calendarRef={calendarRef}
              taskInput={taskInput}
              setTaskInput={setTaskInput}
              taskUrgent={taskUrgent}
              setTaskUrgent={setTaskUrgent}
              taskDraftImage={taskDraftImage}
              setTaskDraftImage={setTaskDraftImage}
              setPreviewImageUrl={setPreviewImageUrl}
              showRepeatJumpDates={showRepeatJumpDates}
              setShowRepeatJumpDates={setShowRepeatJumpDates}
              todayAiringAnime={todayAiringAnime}
              handleLoadCalendar={handleLoadCalendar}
              isViewingToday={isViewingToday}
              isViewingPast={isViewingPast}
              monthCalendarDates={monthCalendarDates}
              monthOneOffDates={monthOneOffDates}
              parsedTaskInput={parsedTaskInput}
              weekDates={weekDates}
              quickJumpDates={quickJumpDates}
              repeatOnlyJumpDates={repeatOnlyJumpDates}
              activeDayTasks={activeDayTasks}
              dayTimeline={dayTimeline}
              dayAnytime={dayAnytime}
              activeDayOpenCount={activeDayOpenCount}
              activeDayDoneCount={activeDayDoneCount}
              submitTaskInput={submitTaskInput}
              handleTaskPaste={handleTaskPaste}
              handleTaskAttachImage={handleTaskAttachImage}
            />
          )}

          {page === 'sparks' && (
            <MainSparksTab
              state={state}
              sparkInput={sparkInput}
              setSparkInput={setSparkInput}
              setPreviewImageUrl={setPreviewImageUrl}
              submitSparkInput={submitSparkInput}
              handleSparkPaste={handleSparkPaste}
            />
          )}

          {page === 'anime' && (
            <MainAnimeTab
              state={state}
              setPage={setPage}
              setSettingsSection={setSettingsSection}
              bgmQuery={bgmQuery}
              setBgmQuery={setBgmQuery}
              bgmMode={bgmMode}
              setBgmMode={setBgmMode}
              setBgmResults={setBgmResults}
              bgmLoading={bgmLoading}
              calendarDay={calendarDay}
              setCalendarDay={setCalendarDay}
              bgmSortBy={bgmSortBy}
              setBgmSortBy={setBgmSortBy}
              bgmSyncing={bgmSyncing}
              selectedAnimeTab={selectedAnimeTab}
              setSelectedAnimeTab={setSelectedAnimeTab}
              effectiveAnimeTab={effectiveAnimeTab}
              localAnimeFilter={localAnimeFilter}
              setLocalAnimeFilter={setLocalAnimeFilter}
              animeSortBy={animeSortBy}
              setAnimeSortBy={setAnimeSortBy}
              setAnimeLimit={setAnimeLimit}
              airingAnime={airingAnime}
              backlogAnime={backlogAnime}
              wishAnime={wishAnime}
              onHoldAnime={onHoldAnime}
              completedAnime={completedAnime}
              activeTabList={activeTabList}
              visibleAnime={visibleAnime}
              hiddenAnimeCount={hiddenAnimeCount}
              visibleBgmResults={visibleBgmResults}
              subscribedSubjectIds={subscribedSubjectIds}
              renderAnimeTitle={renderAnimeTitle}
              renderScoreBadges={renderScoreBadges}
              renderAnimeCard={renderAnimeCard}
              handleSearchBangumi={handleSearchBangumi}
              handleLoadCalendar={handleLoadCalendar}
              handleSyncWatching={handleSyncWatching}
            />
          )}

          {page === 'settings' && (
            <MainSettingsTab
              state={state}
              settingsSection={settingsSection}
              setSettingsSection={setSettingsSection}
              bgmUserInput={bgmUserInput}
              setBgmUserInput={setBgmUserInput}
              bgmTokenInput={bgmTokenInput}
              setBgmTokenInput={setBgmTokenInput}
              bgmSyncing={bgmSyncing}
              bgmConfigHint={bgmConfigHint}
              setBgmConfigHint={setBgmConfigHint}
              desktopProxyExpanded={desktopProxyExpanded}
              setDesktopProxyExpanded={setDesktopProxyExpanded}
              proxyApiDraft={proxyApiDraft}
              setProxyApiDraft={setProxyApiDraft}
              proxyWebDraft={proxyWebDraft}
              setProxyWebDraft={setProxyWebDraft}
              proxyImgDraft={proxyImgDraft}
              setProxyImgDraft={setProxyImgDraft}
              proxyMapDraft={proxyMapDraft}
              setProxyMapDraft={setProxyMapDraft}
              hasDesktopProxy={hasDesktopProxy}
              setHasDesktopProxy={setHasDesktopProxy}
              showBridgeToken={showBridgeToken}
              setShowBridgeToken={setShowBridgeToken}
              bridgePortDraft={bridgePortDraft}
              setBridgePortDraft={setBridgePortDraft}
              bridgeCopied={bridgeCopied}
              setBridgeCopied={setBridgeCopied}
              bridgeExpanded={bridgeExpanded}
              setBridgeExpanded={setBridgeExpanded}
              toggleSyncType={toggleSyncType}
              handleSyncWatching={handleSyncWatching}
              syncUrlDraft={syncUrlDraft}
              setSyncUrlDraft={setSyncUrlDraft}
              syncTokenDraft={syncTokenDraft}
              setSyncTokenDraft={setSyncTokenDraft}
              webdavUrlDraft={webdavUrlDraft}
              setWebdavUrlDraft={setWebdavUrlDraft}
              webdavUserDraft={webdavUserDraft}
              setWebdavUserDraft={setWebdavUserDraft}
              webdavPassDraft={webdavPassDraft}
              setWebdavPassDraft={setWebdavPassDraft}
              showSyncToken={showSyncToken}
              setShowSyncToken={setShowSyncToken}
              syncPairCopied={syncPairCopied}
              setSyncPairCopied={setSyncPairCopied}
              showDebugTools={showDebugTools}
              setShowDebugTools={setShowDebugTools}
              devToolsUnlocked={devToolsUnlocked}
              setDevToolsUnlocked={setDevToolsUnlocked}
              extensionsExpanded={extensionsExpanded}
              setExtensionsExpanded={setExtensionsExpanded}
              devTapRef={devTapRef}
            />
          )}

          {state.toast && (
            <div
              className={`fixed bottom-4 left-1/2 -translate-x-1/2 glass-surface px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap flex items-center gap-3 ${
                state.toast.undoAction ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              <span>{state.toast.message}</span>
              {state.toast.undoAction && (
                <button
                  type="button"
                  onClick={() => void window.reminnote.undoToast()}
                  className="px-2 py-0.5 rounded-full cursor-pointer font-semibold"
                  style={{ background: 'var(--accent-task)', color: '#fff' }}
                >
                  撤销
                </button>
              )}
            </div>
          )}
        </main>
      </div>

      {/* 图片点击放大预览弹层 */}
      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="图片预览"
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-12 right-5 w-8 h-8 rounded-full flex items-center justify-center bg-black/65 text-white cursor-pointer hover:bg-black/85"
            aria-label="关闭预览"
          >
            <X size={16} strokeWidth={2.2} />
          </button>
          <img
            src={previewImageUrl}
            alt="图片预览"
            className="max-w-full max-h-full rounded-[12px] object-contain shadow-2xl border border-white/15"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  )
}
