import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  BellRing,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cloud,
  Cookie,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Gauge,
  ImagePlus,
  Lightbulb,
  Link2,
  Maximize2,
  Minus,
  Palette,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Tv,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { formatQuotaCountdown, formatQuotaResetLocal } from '@shared/agyQuota'
import {
  computeSubReadySlot,
  selectTodayAiringAnime,
  sortAnimeList,
  sortBangumiCandidates,
  type CandidateSortBy
} from '@shared/anime'
import {
  compareTasksByLogicalTime,
  formatFullWorkDateLabel,
  formatMonthHeader,
  formatRelativeSparkTime,
  formatShortWorkDate,
  formatTaskTimeLabel,
  formatWorkDateLabel,
  getMonthCalendarDates,
  getWeekDates,
  shiftWorkDate,
  shiftYearMonth
} from '@shared/date'
import { parseCaptureInput } from '@shared/nlp'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeSortBy,
  AppState,
  BangumiCandidate,
  CaptureImageDraft,
  GlassMaterial,
  NoteItem,
  PetScale,
  SkinId,
  TaskItem,
  TaskKind,
  TaskRepeatRule,
  WidgetMode
} from '@shared/types'

type AnimeTabId = 'airing' | 'backlog' | 'wish' | 'on_hold' | 'completed'

const SYNC_TYPE_OPTIONS: { id: AnimeCollectionStatus; label: string }[] = [
  { id: 'watching', label: '在看' },
  { id: 'wish', label: '想看' },
  { id: 'on_hold', label: '搁置' },
  { id: 'completed', label: '看过' }
]
const ANIME_PAGE_SIZE = 40
const ANIME_SORT_OPTIONS: { value: AnimeSortBy; label: string }[] = [
  { value: 'default', label: '默认排序' },
  { value: 'score_desc', label: '评分最高' },
  { value: 'score_asc', label: '评分最低' },
  { value: 'rank_asc', label: '排名最高' },
  { value: 'user_rate_desc', label: '我的评分' },
  { value: 'air_date_desc', label: '最新开播' },
  { value: 'progress_desc', label: '观看进度' },
  { value: 'title_asc', label: '名称排序' }
]
const BGM_CANDIDATE_SORT_OPTIONS: { value: CandidateSortBy; label: string }[] = [
  { value: 'default', label: '默认排序' },
  { value: 'score_desc', label: '评分最高' },
  { value: 'score_asc', label: '评分最低' },
  { value: 'rank_asc', label: '排名最高' },
  { value: 'title_asc', label: '名称排序' }
]
import { AnimePoster } from './posters'
import { GlassSelect, GlassTimePicker } from './GlassControls'

type PageId = 'schedule' | 'sparks' | 'anime' | 'settings'
type SettingsSection = 'root' | 'pet' | 'sync' | 'reminders' | 'bangumi' | 'quota' | 'appearance' | 'data'

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const WEEK_STRIP_NAMES = ['一', '二', '三', '四', '五', '六', '日']
const SUB_OFFSET_OPTIONS = [0, 30, 45, 60, 90, 120]
const REPEAT_TEXT: Record<TaskRepeatRule, string> = {
  none: '',
  daily: '每天',
  weekday: '工作日',
  weekly: '每周'
}

function getAssetUrl(fileName: string): string {
  return `remin-asset://local/${encodeURIComponent(fileName)}`
}

function TaskRow({
  task,
  todayWorkDate,
  boundaryHour,
  showDate,
  onDefer,
  onPreviewImage
}: {
  task: TaskItem
  todayWorkDate: string
  boundaryHour: number
  showDate?: boolean
  onDefer?: () => void
  onPreviewImage?: (url: string) => void
}): React.JSX.Element {
  const done = task.status === 'done'
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(task.title)
  const [draftWorkDate, setDraftWorkDate] = useState(task.workDate)
  const [draftKind, setDraftKind] = useState<TaskKind>(task.kind)
  const [draftStart, setDraftStart] = useState(task.startTime ?? '09:00')
  const [draftEnd, setDraftEnd] = useState(task.endTime ?? '10:00')
  const [draftRepeat, setDraftRepeat] = useState<TaskRepeatRule>(task.repeatRule)
  const [draftUrgent, setDraftUrgent] = useState(task.urgent)
  const [draftImagePath, setDraftImagePath] = useState<string | null>(task.imagePath)
  const [saving, setSaving] = useState(false)

  const beginEdit = (): void => {
    setDraftTitle(task.title)
    setDraftWorkDate(task.workDate)
    setDraftKind(task.kind)
    setDraftStart(task.startTime ?? '09:00')
    setDraftEnd(task.endTime ?? '10:00')
    setDraftRepeat(task.repeatRule)
    setDraftUrgent(task.urgent)
    setDraftImagePath(task.imagePath)
    setEditing(true)
  }

  const attachFromPasteOrPicker = async (): Promise<void> => {
    const pasted = await window.reminnote.pasteAttachmentImage()
    if (pasted) {
      setDraftImagePath(pasted.fileName)
      return
    }
    const picked = await window.reminnote.pickAttachmentImage()
    if (picked) {
      setDraftImagePath(picked.fileName)
    }
  }

  const handleEditPaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    const items = Array.from(e.clipboardData.items)
    if (items.some((item) => item.type.startsWith('image/'))) {
      e.preventDefault()
      void window.reminnote.pasteAttachmentImage().then((res) => {
        if (res) setDraftImagePath(res.fileName)
      })
    }
  }

  const saveEdit = async (): Promise<void> => {
    if (saving || (!draftTitle.trim() && !draftImagePath)) return
    setSaving(true)
    try {
      const updated = await window.reminnote.updateTask({
        id: task.id,
        title: draftTitle.trim(),
        kind: draftKind,
        workDate: draftWorkDate,
        startTime: draftKind === 'anytime' ? null : draftStart,
        endTime: draftKind === 'range' ? draftEnd : null,
        repeatRule: draftRepeat,
        urgent: draftUrgent,
        imagePath: draftImagePath
      })
      if (updated) setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div
        className={`glass-card bar-left ${draftUrgent ? 'bar-urgent' : 'bar-task'} p-3 pl-4 space-y-2.5`}
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            autoFocus
            value={draftTitle}
            onPaste={handleEditPaste}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') void saveEdit()
              if (e.key === 'Escape') setEditing(false)
            }}
            placeholder="输入计划标题（支持 Ctrl+V 贴图）…"
            className="flex-1 px-2.5 py-1.5 rounded-[7px] border bg-transparent outline-none text-[13px]"
            style={{
              borderColor: 'var(--card-border)',
              color: 'var(--text-main)',
              background: 'var(--ctrl-bg)'
            }}
          />
          <button
            type="button"
            onClick={() => setDraftUrgent((v) => !v)}
            className="px-2.5 py-1.5 rounded-[7px] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            style={{
              background: draftUrgent ? 'var(--accent-urgent-soft)' : 'var(--ctrl-bg)',
              color: draftUrgent ? 'var(--accent-urgent-text)' : 'var(--text-sub)',
              border: draftUrgent ? '1px solid var(--accent-urgent)' : '1px solid transparent'
            }}
          >
            <BellRing size={12} strokeWidth={2} />
            紧急
          </button>
        </div>

        {/* 日期与时间类型 */}
        <div className="flex flex-wrap items-center gap-2 text-xs tabular">
          <input
            type="date"
            value={draftWorkDate}
            onChange={(e) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setDraftWorkDate(e.target.value)
            }}
            className="h-7 px-2 rounded-[7px] border outline-none text-xs tabular"
            style={{
              background: 'var(--ctrl-bg)',
              borderColor: 'var(--card-border)',
              color: 'var(--text-main)'
            }}
          />
          <div className="flex items-center gap-1">
            {([
              ['anytime', '全天'],
              ['time', '定点'],
              ['range', '时段']
            ] as [TaskKind, string][]).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setDraftKind(k)
                  if (k === 'time' && !draftStart) setDraftStart('09:00')
                  if (k === 'range') {
                    if (!draftStart) setDraftStart('09:00')
                    if (!draftEnd) setDraftEnd('10:00')
                  }
                }}
                className="h-7 px-2.5 rounded-[7px] font-semibold cursor-pointer"
                style={{
                  background: draftKind === k ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                  color: draftKind === k ? '#fff' : 'var(--text-sub)'
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {draftKind === 'time' && (
            <GlassTimePicker value={draftStart} onChange={setDraftStart} />
          )}
          {draftKind === 'range' && (
            <div className="flex items-center gap-1">
              <GlassTimePicker value={draftStart} onChange={setDraftStart} />
              <span style={{ color: 'var(--text-muted)' }}>-</span>
              <GlassTimePicker value={draftEnd} onChange={setDraftEnd} />
            </div>
          )}
        </div>

        {/* 重复规则 */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span style={{ color: 'var(--text-muted)' }}>重复：</span>
          {([
            ['none', '不重复'],
            ['daily', '每天'],
            ['weekday', '工作日'],
            ['weekly', '每周']
          ] as [TaskRepeatRule, string][]).map(([rule, label]) => (
            <button
              key={rule}
              type="button"
              onClick={() => setDraftRepeat(rule)}
              className="px-2 py-1 rounded-[6px] font-semibold cursor-pointer"
              style={{
                background: draftRepeat === rule ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                color: draftRepeat === rule ? 'var(--accent-task-text)' : 'var(--text-sub)'
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 图片编辑区 */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {draftImagePath ? (
            <div className="flex items-center gap-2">
              <div className="relative inline-block">
                <img
                  src={getAssetUrl(draftImagePath)}
                  alt="计划附图"
                  onClick={() => onPreviewImage?.(getAssetUrl(draftImagePath))}
                  className="h-16 max-w-[200px] rounded-[8px] object-cover border cursor-zoom-in"
                  style={{ borderColor: 'var(--card-border)' }}
                />
                <button
                  type="button"
                  onClick={() => setDraftImagePath(null)}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white cursor-pointer"
                  data-tip="移除图片"
                  aria-label="移除图片"
                >
                  <X size={11} strokeWidth={2.5} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => void attachFromPasteOrPicker()}
                className="ctrl-btn px-2.5 py-1 font-semibold flex items-center gap-1"
                data-tip="优先粘贴剪贴板图片，无图时选择本地图片"
              >
                <ImagePlus size={12} strokeWidth={1.75} />
                替换图片
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void attachFromPasteOrPicker()}
              className="ctrl-btn px-2.5 py-1 font-semibold flex items-center gap-1"
              data-tip="优先粘贴剪贴板图片，无图时选择本地图片"
            >
              <ImagePlus size={12} strokeWidth={1.75} />
              添加图片（Ctrl+V / 选图）
            </button>
          )}
        </div>

        {/* 操作按钮 */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="ctrl-btn px-3 py-1 text-xs font-semibold"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || (!draftTitle.trim() && !draftImagePath)}
            onClick={() => void saveEdit()}
            className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer disabled:opacity-55"
            style={{ background: draftUrgent ? 'var(--accent-urgent)' : 'var(--accent-task)' }}
          >
            {saving ? '保存中' : '保存修改'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`glass-card bar-left ${task.urgent ? 'bar-urgent' : 'bar-task'} p-3 pl-4 flex items-start gap-3 ${
        done ? 'opacity-60' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => void window.reminnote.toggleTask(task.id)}
        className="w-5 h-5 mt-0.5 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer"
        style={{
          borderColor: done ? 'var(--status-success)' : task.urgent ? 'var(--accent-urgent)' : 'var(--text-muted)',
          background: done ? 'var(--status-success)' : 'transparent',
          color: '#fff'
        }}
        data-tip={done ? '恢复未完成' : '标记完成'}
        aria-label={done ? '恢复未完成' : '标记完成'}
      >
        {done && <Check size={12} strokeWidth={3} />}
      </button>
      <div className="flex-1 min-w-0" onDoubleClick={beginEdit}>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`text-[13px] font-semibold truncate ${done ? 'line-through' : ''}`}>
            {task.title}
          </span>
          {task.urgent && (
            <span
              className="px-1.5 py-0.2 rounded text-[10px] font-semibold shrink-0"
              style={{ background: 'var(--accent-urgent-soft)', color: 'var(--accent-urgent-text)' }}
              data-tip="紧急提醒：穿透免打扰、全屏与静音"
            >
              紧急
            </span>
          )}
        </div>
        <div className="text-xs tabular flex items-center gap-2 mt-0.5" style={{ color: 'var(--text-muted)' }}>
          {showDate && <span>{formatShortWorkDate(task.workDate, todayWorkDate)}</span>}
          <span>{formatTaskTimeLabel(task.kind, task.startTime, task.endTime, boundaryHour)}</span>
          {task.repeatRule !== 'none' && (
            <span
              className="px-1.5 py-0.2 rounded font-semibold"
              style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
            >
              {REPEAT_TEXT[task.repeatRule]}
            </span>
          )}
        </div>
        {task.imagePath && (
          <img
            src={getAssetUrl(task.imagePath)}
            alt="计划附图"
            onClick={() => onPreviewImage?.(getAssetUrl(task.imagePath!))}
            className="mt-2 max-h-28 w-fit rounded-[8px] object-cover border cursor-zoom-in"
            style={{ borderColor: 'var(--card-border)' }}
          />
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {onDefer && (
          <button
            type="button"
            onClick={onDefer}
            className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
          >
            顺延今天
          </button>
        )}
        <button
          type="button"
          onClick={beginEdit}
          className="ctrl-btn w-7 h-7 flex items-center justify-center"
          data-tip="编辑计划"
          aria-label="编辑计划"
        >
          <Pencil size={13} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.toggleTaskUrgent(task.id)}
          className="ctrl-btn w-7 h-7 flex items-center justify-center"
          style={
            task.urgent
              ? { background: 'var(--accent-urgent-soft)', color: 'var(--accent-urgent-text)' }
              : undefined
          }
          data-tip={task.urgent ? '取消紧急提醒' : '设为紧急提醒（穿透免打扰、全屏与静音）'}
          aria-label={task.urgent ? '取消紧急提醒' : '设为紧急提醒'}
        >
          <BellRing size={13} strokeWidth={task.urgent ? 2.2 : 1.75} />
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.deleteTask(task.id)}
          className="ctrl-btn w-7 h-7 flex items-center justify-center"
          data-tip="移除（5 秒内可撤销）"
          aria-label="移除"
        >
          <Trash2 size={13} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  )
}

function NoteCard({
  note,
  onPreviewImage
}: {
  note: NoteItem
  onPreviewImage?: (url: string) => void
}): React.JSX.Element {
  return (
    <div className="glass-card bar-left bar-spark p-3.5 pl-4 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold" style={{ color: 'var(--accent-spark-text)' }}>
          {formatRelativeSparkTime(note.createdAt)}
        </span>
        {note.url && (
          <button
            type="button"
            onClick={() => void window.reminnote.openExternalUrl(note.url!)}
            className="flex items-center gap-1 hover:underline cursor-pointer"
            style={{ color: 'var(--accent-task-text)' }}
            data-tip="打开链接"
          >
            <ExternalLink size={12} strokeWidth={1.75} />
            链接
          </button>
        )}
      </div>

      <div className="text-[13px] whitespace-pre-wrap break-words leading-relaxed">
        {note.content}
      </div>

      {note.imagePath && (
        <img
          src={getAssetUrl(note.imagePath)}
          alt="闪念截图"
          onClick={() => onPreviewImage?.(getAssetUrl(note.imagePath!))}
          className="max-h-40 w-fit rounded-[8px] object-cover border cursor-zoom-in"
          style={{ borderColor: 'var(--card-border)' }}
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1 mt-auto">
        <button
          type="button"
          onClick={() => void window.reminnote.promoteNoteToTask(note.id)}
          className="px-2.5 py-1 rounded-[7px] text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
        >
          转计划
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.archiveNoteToMarkdown(note.id)}
          className="px-2.5 py-1 rounded-[7px] text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
        >
          归档 MD
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.dismissNote(note.id)}
          className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
        >
          划掉
        </button>
      </div>
    </div>
  )
}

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
            <div className="space-y-4 w-full max-w-[1320px] mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-[16px] font-semibold">日程</h1>
                    {!isViewingToday && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                        style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
                      >
                        {isViewingPast ? '过去' : '未来'}
                      </span>
                    )}
                  </div>
                </div>

                {/* 紧凑日期切换器 */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, -7))}
                    className="ctrl-btn w-6 h-7 flex items-center justify-center"
                    data-tip="上一周"
                    aria-label="上一周"
                  >
                    <ChevronLeft size={13} strokeWidth={1.75} />
                  </button>
                  <div ref={calendarRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (!calendarOpen) setCalendarMonth(selectedDate.slice(0, 7))
                        setCalendarOpen((prev) => !prev)
                      }}
                      className="h-7 px-2.5 rounded-[7px] border text-xs tabular flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={{
                        background: calendarOpen ? 'var(--ctrl-hover)' : 'var(--ctrl-bg)',
                        borderColor: calendarOpen ? 'var(--accent-task)' : 'var(--card-border)',
                        color: 'var(--text-main)'
                      }}
                      data-tip="选择任意日期查看过去或未来计划"
                    >
                      <span>{selectedDate.replace(/-/g, '/')}</span>
                      <CalendarDays size={12} strokeWidth={1.75} className="opacity-75" />
                    </button>

                    {calendarOpen && (
                      <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[252px] rounded-[12px] p-2.5 glass-popover">
                        <div className="flex items-center justify-between gap-1 mb-2">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -12))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="上一年"
                              aria-label="上一年"
                            >
                              <ChevronsLeft size={12} strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -1))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="上一月"
                              aria-label="上一月"
                            >
                              <ChevronLeft size={12} strokeWidth={1.75} />
                            </button>
                          </div>
                          <span className="text-xs font-semibold tabular" style={{ color: 'var(--text-main)' }}>
                            {formatMonthHeader(`${calendarMonth}-01`)}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 1))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="下一月"
                              aria-label="下一月"
                            >
                              <ChevronRight size={12} strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 12))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="下一年"
                              aria-label="下一年"
                            >
                              <ChevronsRight size={12} strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-7 gap-0.5 mb-1">
                          {WEEK_STRIP_NAMES.map((name) => (
                            <div
                              key={name}
                              className="h-5 flex items-center justify-center text-[10px] font-semibold"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {name}
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-7 gap-0.5">
                          {monthCalendarDates.map((d) => {
                            const inMonth = d.startsWith(calendarMonth)
                            const isSelected = d === selectedDate
                            const isToday = d === state.todayWorkDate
                            const summary = state.taskDateCounts[d]
                            const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                            const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                            const hasDone = (summary?.done ?? 0) > 0
                            const dayNum = Number(d.slice(8, 10))
                            return (
                              <button
                                key={d}
                                type="button"
                                onClick={() => {
                                  setSelectedDate(d)
                                  setCalendarOpen(false)
                                }}
                                className={`relative h-8 rounded-[7px] flex items-center justify-center text-[11px] tabular cursor-pointer ${
                                  isSelected ? '' : 'calendar-day-btn'
                                }`}
                                style={{
                                  background: isSelected
                                    ? 'var(--accent-task)'
                                    : isToday
                                      ? 'var(--accent-task-soft)'
                                      : 'transparent',
                                  border: isToday && !isSelected
                                    ? '1px solid var(--accent-task)'
                                    : '1px solid transparent',
                                  color: isSelected
                                    ? '#FFFFFF'
                                    : isToday
                                      ? 'var(--accent-task-text)'
                                      : 'var(--text-main)',
                                  fontWeight: isSelected || isToday ? 600 : 400,
                                  opacity: inMonth || isSelected || isToday ? 1 : 0.36
                                }}
                                data-tip={
                                  summary
                                    ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                                    : d
                                }
                              >
                                <span>{dayNum}</span>
                                {hasOneOffOpen ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected ? '#FFFFFF' : 'var(--accent-task)'
                                    }}
                                  />
                                ) : hasRepeatOnlyOpen ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected
                                        ? 'rgba(255, 255, 255, 0.5)'
                                        : 'var(--text-muted)',
                                      opacity: isSelected ? 1 : 0.45
                                    }}
                                  />
                                ) : hasDone ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected
                                        ? 'rgba(255, 255, 255, 0.72)'
                                        : 'var(--status-success)'
                                    }}
                                  />
                                ) : null}
                              </button>
                            )
                          })}
                        </div>

                        <div
                          className="pt-2 mt-1.5 border-t flex items-center justify-between text-[11px]"
                          style={{ borderColor: 'var(--card-border)' }}
                        >
                          <div className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: 'var(--accent-task)' }}
                              />
                              专项
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full opacity-45"
                                style={{ background: 'var(--text-muted)' }}
                              />
                              日常
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: 'var(--status-success)' }}
                              />
                              完成
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDate(state.todayWorkDate)
                              setCalendarOpen(false)
                            }}
                            className="px-2 py-0.5 rounded-[5px] font-semibold cursor-pointer"
                            style={{
                              background: 'var(--accent-task-soft)',
                              color: 'var(--accent-task-text)'
                            }}
                          >
                            回到今天
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, 7))}
                    className="ctrl-btn w-6 h-7 flex items-center justify-center"
                    data-tip="下一周"
                    aria-label="下一周"
                  >
                    <ChevronRight size={13} strokeWidth={1.75} />
                  </button>
                  {!isViewingToday && (
                    <button
                      type="button"
                      onClick={() => setSelectedDate(state.todayWorkDate)}
                      className="h-7 px-2 rounded-[7px] text-xs font-semibold cursor-pointer"
                      style={{
                        background: 'var(--accent-task-soft)',
                        color: 'var(--accent-task-text)'
                      }}
                    >
                      今天
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_312px] gap-4 xl:gap-5 items-start">
                <div className="space-y-4 min-w-0">

              {/* 紧凑单行周视图条 */}
              <div className="glass-card px-2 py-1.5 space-y-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, -1))}
                    className="ctrl-btn w-5 h-7 flex items-center justify-center shrink-0"
                    data-tip="前一天"
                    aria-label="前一天"
                  >
                    <ChevronLeft size={12} strokeWidth={1.75} />
                  </button>
                  <div className="grid grid-cols-7 gap-1 flex-1">
                    {weekDates.map((d, idx) => {
                      const isSelected = d === selectedDate
                      const isToday = d === state.todayWorkDate
                      const summary = state.taskDateCounts[d]
                      const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                      const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                      const hasDone = (summary?.done ?? 0) > 0
                      const monthNum = Number(d.slice(5, 7))
                      const dayNum = Number(d.slice(8, 10))
                      const dayText = dayNum === 1 ? `${monthNum}/1` : String(dayNum)
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className="h-7 px-1 rounded-[6px] flex items-center justify-center gap-1 cursor-pointer transition-colors border tabular"
                          style={{
                            background: isSelected
                              ? 'var(--accent-task)'
                              : isToday
                                ? 'var(--accent-task-soft)'
                                : 'transparent',
                            borderColor: isSelected
                              ? 'transparent'
                              : isToday
                                ? 'var(--accent-task)'
                                : 'transparent',
                            color: isSelected
                              ? '#FFFFFF'
                              : isToday
                                ? 'var(--accent-task-text)'
                                : 'var(--text-main)'
                          }}
                          data-tip={
                            summary
                              ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                              : d
                          }
                        >
                          <span
                            className="text-[11px] leading-none"
                            style={{ opacity: isSelected ? 0.88 : 0.65 }}
                          >
                            {WEEK_STRIP_NAMES[idx]}
                          </span>
                          <span className="text-[12px] font-semibold leading-none">{dayText}</span>
                          {hasOneOffOpen ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected ? '#FFFFFF' : 'var(--accent-task)'
                              }}
                            />
                          ) : hasRepeatOnlyOpen ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected
                                  ? 'rgba(255, 255, 255, 0.5)'
                                  : 'var(--text-muted)',
                                opacity: isSelected ? 1 : 0.45
                              }}
                            />
                          ) : hasDone ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected
                                  ? 'rgba(255, 255, 255, 0.72)'
                                  : 'var(--status-success)'
                              }}
                            />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, 1))}
                    className="ctrl-btn w-5 h-7 flex items-center justify-center shrink-0"
                    data-tip="后一天"
                    aria-label="后一天"
                  >
                    <ChevronRight size={12} strokeWidth={1.75} />
                  </button>
                </div>

                {/* 其他有待办日期的快捷跳转胶囊（专项直显，纯日常重复可折叠） */}
                {(quickJumpDates.length > 0 || repeatOnlyJumpDates.length > 0) && (
                  <div
                    className="flex flex-wrap items-center gap-1 pt-1 border-t text-[11px] tabular"
                    style={{ borderColor: 'var(--card-border)' }}
                  >
                    <span className="px-0.5" style={{ color: 'var(--text-muted)' }}>
                      其他待办：
                    </span>
                    {quickJumpDates.map(([date, summary]) => {
                      const year = date.slice(0, 4)
                      const month = Number(date.slice(5, 7))
                      const day = Number(date.slice(8, 10))
                      const label =
                        year === state.todayWorkDate.slice(0, 4)
                          ? `${month}月${day}日`
                          : `${year}年${month}月${day}日`
                      return (
                        <button
                          key={date}
                          type="button"
                          onClick={() => setSelectedDate(date)}
                          className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-semibold"
                          style={{ color: 'var(--text-sub)' }}
                          data-tip={`${date}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open}）`}
                        >
                          {label} · {summary.oneOffOpen}
                        </button>
                      )
                    })}
                    {repeatOnlyJumpDates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowRepeatJumpDates((v) => !v)}
                        className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-semibold inline-flex items-center gap-0.5"
                        style={{ color: 'var(--text-muted)' }}
                        data-tip="展开或折叠仅含日常重复任务的日期"
                      >
                        日常 +{repeatOnlyJumpDates.length}天
                        {showRepeatJumpDates ? (
                          <ChevronDown size={11} strokeWidth={2} />
                        ) : (
                          <ChevronRight size={11} strokeWidth={2} />
                        )}
                      </button>
                    )}
                    {showRepeatJumpDates &&
                      repeatOnlyJumpDates.map(([date, summary]) => {
                        const year = date.slice(0, 4)
                        const month = Number(date.slice(5, 7))
                        const day = Number(date.slice(8, 10))
                        const label =
                          year === state.todayWorkDate.slice(0, 4)
                            ? `${month}月${day}日`
                            : `${year}年${month}月${day}日`
                        return (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setSelectedDate(date)}
                            className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                            data-tip={`${date}（日常重复 ${summary.open}）`}
                          >
                            {label} · {summary.open}
                          </button>
                        )
                      })}
                  </div>
                )}
              </div>

              {/* 今日新番快捷条（追番主线首屏露出） */}
              <div className="glass-card bar-left bar-anime px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPage('anime')}
                    className="inline-flex items-center gap-1.5 font-semibold shrink-0 cursor-pointer"
                    style={{ color: 'var(--accent-anime-text)' }}
                  >
                    <Tv size={13} strokeWidth={2} />
                    <span>{todayAiringAnime.length > 0 ? `今日新番 ${todayAiringAnime.length}` : '追番雷达'}</span>
                  </button>
                  {todayAiringAnime.length > 0 ? (
                    todayAiringAnime.slice(0, 3).map(({ item, slot }) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPage('anime')}
                        className="ctrl-btn px-2 py-0.5 rounded-[6px] inline-flex items-center gap-1.5 max-w-[220px]"
                      >
                        <span className="tabular font-semibold" style={{ color: 'var(--accent-anime-text)' }}>
                          {slot.readyTime}
                        </span>
                        <span className="truncate">{item.title}</span>
                      </button>
                    ))
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>今日无连载更新</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {todayAiringAnime.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPage('anime')
                        void handleLoadCalendar()
                      }}
                      className="ctrl-btn px-2 py-0.5 rounded-[6px] font-semibold"
                    >
                      本季新番
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPage('anime')}
                    className="ctrl-btn px-2 py-0.5 rounded-[6px] font-semibold"
                    style={{ color: 'var(--accent-anime-text)' }}
                  >
                    全部 →
                  </button>
                </div>
              </div>

              {/* 自然语言快速录入 */}
              <div
                className={`glass-card bar-left ${
                  taskUrgent || parsedTaskInput.urgent ? 'bar-urgent' : 'bar-task'
                } p-3 pl-4 space-y-2`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={taskInput}
                    onPaste={handleTaskPaste}
                    onChange={(e) => setTaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitTaskInput()
                    }}
                    placeholder="明天 14:00 开会"
                    className="flex-1 bg-transparent outline-none text-[13px]"
                    style={{ color: 'var(--text-main)' }}
                  />
                  <button
                    type="button"
                    onClick={handleTaskAttachImage}
                    className="ctrl-btn w-7 h-7 flex items-center justify-center shrink-0"
                    data-tip="粘贴剪贴板图片，无图时选择本地图片"
                    aria-label="添加计划图片"
                  >
                    <ImagePlus size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskUrgent((prev) => !prev)}
                    className="px-2.5 py-1 rounded-[8px] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                    style={{
                      background:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent-soft)'
                          : 'var(--ctrl-bg)',
                      color:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent-text)'
                          : 'var(--text-sub)',
                      border:
                        taskUrgent || parsedTaskInput.urgent
                          ? '1px solid var(--accent-urgent)'
                          : '1px solid transparent'
                    }}
                    data-tip="紧急提醒：无论免打扰、全屏或静音均强制弹出"
                  >
                    <BellRing size={12} strokeWidth={2} />
                    紧急
                  </button>
                  <button
                    type="button"
                    onClick={submitTaskInput}
                    className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer shrink-0"
                    style={{
                      background:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent)'
                          : 'var(--accent-task)'
                    }}
                  >
                    添加计划
                  </button>
                </div>
                {(taskInput.trim() || taskDraftImage) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular">
                    {(taskUrgent || parsedTaskInput.urgent) && (
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        紧急
                      </span>
                    )}
                    <span
                      className="px-2 py-0.5 rounded-full font-semibold"
                      style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                    >
                      {parsedTaskInput.suggestedMode === 'task'
                        ? parsedTaskInput.previewLabel
                        : isViewingToday
                          ? '今日全天'
                          : `${formatShortWorkDate(selectedDate, state.todayWorkDate)}全天`}
                    </span>
                    <span style={{ color: 'var(--text-sub)' }}>
                      标题：{taskInput.trim() ? parsedTaskInput.title : '（图片计划）'}
                    </span>
                  </div>
                )}
                {taskDraftImage && (
                  <div className="flex items-center gap-2.5 pt-0.5">
                    <div className="relative inline-block">
                      <img
                        src={taskDraftImage.url}
                        alt="待添加计划图片"
                        onClick={() => setPreviewImageUrl(taskDraftImage.url)}
                        className="h-14 max-w-[180px] rounded-[8px] object-cover border cursor-zoom-in"
                        style={{ borderColor: 'var(--card-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setTaskDraftImage(null)}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white cursor-pointer"
                        data-tip="移除图片"
                        aria-label="移除图片"
                      >
                        <X size={11} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 昨日未完（仅在浏览今天时提示，防止遗漏） */}
              {isViewingToday && state.overdueTasks.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px] font-semibold">
                      昨日未完（{state.overdueTasks.length}）
                    </h2>
                    <button
                      type="button"
                      onClick={() => void window.reminnote.deferAllOverdueToToday()}
                      className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
                    >
                      一键顺延到今天
                    </button>
                  </div>
                  <div className="space-y-2">
                    {state.overdueTasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        todayWorkDate={state.todayWorkDate}
                        boundaryHour={state.dayBoundaryHour}
                        showDate
                        onDefer={() => void window.reminnote.deferTaskToToday(t.id)}
                        onPreviewImage={setPreviewImageUrl}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 当前选中日期的计划 */}
              {!isViewingToday && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <h2 className="text-[13px] font-semibold tabular">
                    {formatFullWorkDateLabel(selectedDate, state.todayWorkDate)} ·{' '}
                    {isViewingPast ? '过去计划' : '未来计划'}
                  </h2>
                  {activeDayTasks.length > 0 && (
                    <span className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                      待办 {activeDayOpenCount} · 已完成 {activeDayDoneCount}
                    </span>
                  )}
                </div>
              )}

              {!isViewingToday && activeDayTasks.length === 0 ? (
                <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                  暂无计划
                </div>
              ) : (
                <>
                  {/* 时间轴 */}
                  <section className="space-y-2">
                    <h2 className="text-[13px] font-semibold">
                      {isViewingToday ? '今日时间轴' : '时间轴'}
                    </h2>
                    {dayTimeline.length === 0 ? (
                      <div className="glass-card p-3.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        暂无定时计划
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {dayTimeline.map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            todayWorkDate={state.todayWorkDate}
                            boundaryHour={state.dayBoundaryHour}
                            onDefer={
                              isViewingPast && t.status === 'open'
                                ? () => void window.reminnote.deferTaskToToday(t.id)
                                : undefined
                            }
                            onPreviewImage={setPreviewImageUrl}
                          />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 全天计划 */}
                  {dayAnytime.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[13px] font-semibold">
                        {isViewingToday ? '今日全天' : '全天计划'}
                      </h2>
                      <div className="space-y-2">
                        {dayAnytime.map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            todayWorkDate={state.todayWorkDate}
                            boundaryHour={state.dayBoundaryHour}
                            onDefer={
                              isViewingPast && t.status === 'open'
                                ? () => void window.reminnote.deferTaskToToday(t.id)
                                : undefined
                            }
                            onPreviewImage={setPreviewImageUrl}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
                </div>

                {/* 宽屏右侧常驻月历与本月专项 */}
                <aside className="hidden xl:block sticky top-0 space-y-3">
                  <div className="glass-card p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -12))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="上一年"
                        >
                          <ChevronsLeft size={12} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -1))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="上一月"
                        >
                          <ChevronLeft size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                      <span className="text-[13px] font-semibold tabular" style={{ color: 'var(--text-main)' }}>
                        {formatMonthHeader(`${calendarMonth}-01`)}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 1))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="下一月"
                        >
                          <ChevronRight size={12} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 12))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="下一年"
                        >
                          <ChevronsRight size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-0.5">
                      {WEEK_STRIP_NAMES.map((name) => (
                        <div
                          key={name}
                          className="h-5 flex items-center justify-center text-[10px] font-semibold"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {name}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {monthCalendarDates.map((d) => {
                        const inMonth = d.startsWith(calendarMonth)
                        const isSelected = d === selectedDate
                        const isToday = d === state.todayWorkDate
                        const summary = state.taskDateCounts[d]
                        const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                        const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                        const hasDone = (summary?.done ?? 0) > 0
                        const dayNum = Number(d.slice(8, 10))
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setSelectedDate(d)}
                            className={`relative h-9 rounded-[8px] flex items-center justify-center text-[12px] tabular cursor-pointer ${
                              isSelected ? '' : 'calendar-day-btn'
                            }`}
                            style={{
                              background: isSelected
                                ? 'var(--accent-task)'
                                : isToday
                                  ? 'var(--accent-task-soft)'
                                  : 'transparent',
                              border: isToday && !isSelected
                                ? '1px solid var(--accent-task)'
                                : '1px solid transparent',
                              color: isSelected
                                ? '#FFFFFF'
                                : isToday
                                  ? 'var(--accent-task-text)'
                                  : 'var(--text-main)',
                              fontWeight: isSelected || isToday ? 600 : 400,
                              opacity: inMonth || isSelected || isToday ? 1 : 0.34
                            }}
                            data-tip={
                              summary
                                ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                                : d
                            }
                          >
                            <span>{dayNum}</span>
                            {hasOneOffOpen ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{ background: isSelected ? '#FFFFFF' : 'var(--accent-task)' }}
                              />
                            ) : hasRepeatOnlyOpen ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{
                                  background: isSelected ? 'rgba(255, 255, 255, 0.5)' : 'var(--text-muted)',
                                  opacity: isSelected ? 1 : 0.45
                                }}
                              />
                            ) : hasDone ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{
                                  background: isSelected ? 'rgba(255, 255, 255, 0.72)' : 'var(--status-success)'
                                }}
                              />
                            ) : null}
                          </button>
                        )
                      })}
                    </div>

                    <div
                      className="pt-2 border-t flex items-center justify-between text-[11px]"
                      style={{ borderColor: 'var(--card-border)' }}
                    >
                      <div className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent-task)' }} />
                          专项
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full opacity-45" style={{ background: 'var(--text-muted)' }} />
                          日常
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--status-success)' }} />
                          完成
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedDate(state.todayWorkDate)}
                        className="px-2 py-0.5 rounded-[5px] font-semibold cursor-pointer"
                        style={{
                          background: 'var(--accent-task-soft)',
                          color: 'var(--accent-task-text)'
                        }}
                      >
                        今天
                      </button>
                    </div>
                  </div>

                  {monthOneOffDates.length > 0 && (
                    <div className="glass-card p-3 space-y-2">
                      <div className="text-[12px] font-semibold" style={{ color: 'var(--text-sub)' }}>
                        本月专项
                      </div>
                      <div className="space-y-1">
                        {monthOneOffDates.map(([date, summary]) => {
                          const month = Number(date.slice(5, 7))
                          const day = Number(date.slice(8, 10))
                          const active = date === selectedDate
                          return (
                            <button
                              key={date}
                              type="button"
                              onClick={() => setSelectedDate(date)}
                              className="w-full px-2.5 py-1.5 rounded-[8px] flex items-center justify-between text-xs tabular cursor-pointer transition-colors"
                              style={{
                                background: active ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                                color: active ? 'var(--accent-task-text)' : 'var(--text-main)'
                              }}
                            >
                              <span className="font-semibold">
                                {month}月{day}日
                              </span>
                              <span style={{ color: active ? 'var(--accent-task-text)' : 'var(--text-sub)' }}>
                                {summary.oneOffOpen} 项
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </aside>
              </div>
            </div>
          )}

          {page === 'sparks' && (
            <div className="space-y-4 w-full max-w-[1320px] mx-auto">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-[16px] font-semibold">灵感箱</h1>
                <button
                  type="button"
                  onClick={() => void window.reminnote.openFolder('notes')}
                  className="ctrl-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <FolderOpen size={13} strokeWidth={1.75} />
                  打开 notes 目录
                </button>
              </div>

              {/* 快记输入框（支持贴图） */}
              <div className="glass-card bar-left bar-spark p-3 pl-4 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sparkInput}
                    onPaste={handleSparkPaste}
                    onChange={(e) => setSparkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitSparkInput()
                    }}
                    placeholder="记录想法、链接或贴图…"
                    className="flex-1 bg-transparent outline-none text-[13px]"
                    style={{ color: 'var(--text-main)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void window.reminnote.pasteCaptureImage()}
                    className="ctrl-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <ImagePlus size={13} strokeWidth={1.75} />
                    粘贴截图
                  </button>
                  <button
                    type="button"
                    onClick={submitSparkInput}
                    className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer shrink-0"
                    style={{ background: 'var(--accent-spark)' }}
                  >
                    保存闪念
                  </button>
                </div>
                {state.captureDraftImage && (
                  <div className="flex items-center gap-2.5">
                    <div className="relative inline-block">
                      <img
                        src={state.captureDraftImage.url}
                        alt="待保存截图"
                        className="h-14 max-w-[180px] rounded-[8px] object-cover border"
                        style={{ borderColor: 'var(--card-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => void window.reminnote.clearCaptureImage()}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white cursor-pointer"
                        data-tip="移除截图"
                        aria-label="移除截图"
                      >
                        <X size={11} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 拾光重温 */}
              {state.revisitNote && (
                <section className="space-y-2">
                  <h2 className="text-[13px] font-semibold">拾光重温</h2>
                  <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--accent-spark-text)' }}>
                        {formatRelativeSparkTime(state.revisitNote.createdAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void window.reminnote.promoteNoteToTask(state.revisitNote!.id)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                        >
                          转计划
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.archiveNoteToMarkdown(state.revisitNote!.id)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
                        >
                          归档 MD
                        </button>
                      </div>
                    </div>
                    <div className="text-[14px] whitespace-pre-wrap break-words">
                      {state.revisitNote.content}
                    </div>
                  </div>
                </section>
              )}

              {/* 活跃闪念网格 */}
              <section className="space-y-2">
                <h2 className="text-[13px] font-semibold">全部闪念（{state.notes.length}）</h2>
                {state.notes.length === 0 ? (
                  <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                    暂无闪念
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                    {state.notes.map((n) => (
                      <NoteCard key={n.id} note={n} onPreviewImage={setPreviewImageUrl} />
                    ))}
                  </div>
                )}
              </section>

              {/* 已归档 Markdown 列表 */}
              {state.archivedNotes.length > 0 && (
                <section className="space-y-2 pt-1">
                  <h2 className="text-[13px] font-semibold">已归档 Markdown</h2>
                  <div className="space-y-1.5">
                    {state.archivedNotes.map((n) => (
                      <div
                        key={n.id}
                        className="glass-card px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText size={13} strokeWidth={1.75} style={{ color: 'var(--accent-spark-text)' }} />
                          <span className="truncate font-semibold">{n.archivedMdPath ?? n.content}</span>
                        </div>
                        <span className="tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {formatRelativeSparkTime(n.updatedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {page === 'anime' && (
            <div className="space-y-4 w-full max-w-[1400px] mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-[16px] font-semibold">追番雷达</h1>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSyncWatching()}
                    disabled={bgmSyncing || Boolean(state.bangumiSyncProgress?.active)}
                    className="px-3 py-1.5 rounded-[8px] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ background: 'var(--accent-spark)' }}
                  >
                    <RefreshCw
                      size={13}
                      strokeWidth={1.75}
                      className={bgmSyncing || state.bangumiSyncProgress?.active ? 'animate-spin' : ''}
                    />
                    {bgmSyncing || state.bangumiSyncProgress?.active ? '同步中…' : '一键同步收藏'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = state.bangumiUsername.trim()
                      void window.reminnote.openBangumiWeb(
                        trimmed ? `/anime/list/${encodeURIComponent(trimmed)}/do` : '/'
                      )
                    }}
                    className="ctrl-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                    data-tip={
                      state.bangumiUsername.trim()
                        ? '打开我的 Bangumi 在看页（优先官方，打不开自动切反代）'
                        : '打开 Bangumi 主页（优先官方，打不开自动切反代）'
                    }
                  >
                    <ExternalLink size={13} strokeWidth={1.75} />
                    打开 Bangumi
                  </button>
                </div>
              </div>

              {/* 搜番 / 本季放送工具条 */}
              <div className="glass-card bar-left bar-anime p-3 pl-4 flex flex-wrap items-center gap-2">
                <Search size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={bgmQuery}
                  onChange={(e) => setBgmQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchBangumi()
                  }}
                  placeholder="搜索 Bangumi 番剧…"
                  className="flex-1 min-w-[200px] bg-transparent outline-none text-[13px]"
                  style={{ color: 'var(--text-main)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSearchBangumi()}
                  disabled={bgmLoading}
                  className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-anime)' }}
                >
                  {bgmLoading && bgmMode === 'search' ? '搜索中…' : '搜番'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadCalendar()}
                  disabled={bgmLoading}
                  className="ctrl-btn px-3 py-1 text-xs font-semibold disabled:opacity-60"
                >
                  {bgmLoading && bgmMode === 'calendar' ? '加载中…' : '本季新番'}
                </button>
                {bgmMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      setBgmMode('none')
                      setBgmResults([])
                    }}
                    className="ctrl-btn w-7 h-7 flex items-center justify-center"
                    data-tip="收起列表"
                    aria-label="收起列表"
                  >
                    <X size={13} strokeWidth={1.75} />
                  </button>
                )}
              </div>

              {/* Bangumi 同步实时进度条 */}
              {state.bangumiSyncProgress && (
                <div className="glass-card bar-left bar-spark p-3 pl-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{state.bangumiSyncProgress.stage}</span>
                    <span className="tabular shrink-0" style={{ color: 'var(--text-sub)' }}>
                      {state.bangumiSyncProgress.syncedItems > 0
                        ? `已拉取 ${state.bangumiSyncProgress.syncedItems} 部 · `
                        : ''}
                      {state.bangumiSyncProgress.percent}%
                    </span>
                  </div>
                  <div
                    className="h-1.5 rounded-full overflow-hidden"
                    style={{ background: 'var(--ctrl-bg)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${state.bangumiSyncProgress.percent}%`,
                        background:
                          state.bangumiSyncProgress.active
                            ? 'var(--accent-spark)'
                            : state.bangumiSyncProgress.percent >= 100
                              ? 'var(--status-success)'
                              : 'var(--accent-anime)'
                      }}
                    />
                  </div>
                </div>
              )}

              {/* 搜索结果 / 本季新番列表 */}
              {bgmMode !== 'none' && (
                <section className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[13px] font-semibold">
                        {bgmMode === 'search' ? '搜索结果' : '本季每日放送'}
                      </h2>
                      {bgmMode === 'calendar' && (
                        <div className="flex flex-wrap gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => setCalendarDay('all')}
                            className="px-2 py-0.5 rounded-[6px] font-semibold cursor-pointer"
                            style={{
                              background: calendarDay === 'all' ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                              color: calendarDay === 'all' ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            全部
                          </button>
                          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setCalendarDay(d)}
                              className="px-2 py-0.5 rounded-[6px] font-semibold cursor-pointer"
                              style={{
                                background: calendarDay === d ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                                color: calendarDay === d ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {WEEKDAY_NAMES[d]}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span style={{ color: 'var(--text-muted)' }}>排序</span>
                      <GlassSelect
                        value={bgmSortBy}
                        options={BGM_CANDIDATE_SORT_OPTIONS}
                        onChange={setBgmSortBy}
                        tip="切换本季新番 / 搜索结果排序"
                        minWidth={92}
                      />
                    </div>
                  </div>
                  {bgmLoading ? (
                    <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                      正在加载…
                    </div>
                  ) : visibleBgmResults.length === 0 ? (
                    <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {bgmMode === 'search' ? '未找到匹配番剧' : '该日暂无新番'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {visibleBgmResults.map((c) => {
                        const subscribed = subscribedSubjectIds.has(c.subjectId)
                        return (
                          <div
                            key={c.subjectId}
                            className="glass-card p-2.5 flex items-center gap-3"
                          >
                            <AnimePoster id="frieren" posterUrl={c.posterUrl} width={42} height={56} />
                            <div className="min-w-0 flex-1 space-y-1">
                              {renderAnimeTitle(c.title, c.subjectId)}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                                <span className="truncate">
                                  {WEEKDAY_NAMES[c.weekday] ?? '周五'}
                                  {c.airTime ? ` ${c.airTime}` : ''} · 共 {c.totalEp} 集
                                </span>
                                {renderScoreBadges(c.score, c.rank)}
                              </div>
                              <button
                                type="button"
                                disabled={subscribed}
                                onClick={() => void window.reminnote.subscribeAnime(c)}
                                className="px-2.5 py-0.5 rounded-[6px] text-xs font-semibold cursor-pointer disabled:opacity-60"
                                style={{
                                  background: subscribed ? 'var(--ctrl-bg)' : 'var(--accent-anime-soft)',
                                  color: subscribed ? 'var(--text-muted)' : 'var(--accent-anime-text)'
                                }}
                              >
                                {subscribed ? '已订阅' : '+ 订阅'}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* 我的追番列表（5 分类标签 + 本地筛选 + 分页展开） */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([
                      ['airing', `连载追更 (${airingAnime.length})`],
                      ['backlog', `老番补番 (${backlogAnime.length})`],
                      ['wish', `想看 (${wishAnime.length})`],
                      ['on_hold', `搁置 (${onHoldAnime.length})`],
                      ['completed', `看过 (${completedAnime.length})`]
                    ] as const).map(([id, label]) => {
                      const active = effectiveAnimeTab === id
                      const activeColor =
                        id === 'airing'
                          ? 'var(--accent-anime)'
                          : id === 'backlog' || id === 'completed'
                            ? 'var(--accent-spark)'
                            : 'var(--accent-task)'
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setSelectedAnimeTab(id)
                            setAnimeLimit(ANIME_PAGE_SIZE)
                          }}
                          className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                          style={{
                            background: active ? activeColor : 'var(--ctrl-bg)',
                            color: active ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 本地筛选与排序 */}
                {activeTabList.length > 0 || localAnimeFilter ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={localAnimeFilter}
                      onChange={(e) => {
                        setLocalAnimeFilter(e.target.value)
                        setAnimeLimit(ANIME_PAGE_SIZE)
                      }}
                      placeholder="筛选当前分类的番名…"
                      className="flex-1 min-w-[160px] max-w-[280px] px-2.5 py-1 rounded-[8px] border outline-none text-xs"
                      style={{
                        background: 'var(--ctrl-bg)',
                        borderColor: 'var(--card-border)',
                        color: 'var(--text-main)'
                      }}
                    />
                    {localAnimeFilter && (
                      <button
                        type="button"
                        onClick={() => setLocalAnimeFilter('')}
                        className="ctrl-btn px-2 py-1 text-xs"
                      >
                        清除
                      </button>
                    )}
                    <div className="ml-auto flex items-center gap-1.5 text-xs">
                      <span style={{ color: 'var(--text-muted)' }}>排序</span>
                      <GlassSelect
                        value={animeSortBy}
                        options={ANIME_SORT_OPTIONS}
                        onChange={(next) => {
                          setAnimeSortBy(next)
                          setAnimeLimit(ANIME_PAGE_SIZE)
                        }}
                        tip="切换追番列表排序方式"
                        minWidth={92}
                      />
                    </div>
                  </div>
                ) : null}

                {visibleAnime.length > 0 ? (
                  <div
                    className={
                      effectiveAnimeTab === 'completed'
                        ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5'
                        : 'grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3'
                    }
                  >
                    {visibleAnime.map(renderAnimeCard)}
                  </div>
                ) : (
                  <div className="glass-card p-4 text-xs flex flex-wrap items-center justify-between gap-2" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      {localAnimeFilter
                        ? '未找到匹配的番剧'
                        : effectiveAnimeTab === 'airing'
                          ? '暂无连载新番'
                          : '当前分类暂无番剧'}
                    </span>
                    {!localAnimeFilter && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleLoadCalendar()}
                          className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
                        >
                          本季新番
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPage('settings')
                            setSettingsSection('bangumi')
                          }}
                          className="px-2.5 py-1 rounded-[6px] text-xs font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                        >
                          绑定 Bangumi
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {hiddenAnimeCount > 0 && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setAnimeLimit((n) => n + ANIME_PAGE_SIZE)}
                      className="ctrl-btn px-4 py-1.5 text-xs font-semibold tabular"
                    >
                      展开其余 {hiddenAnimeCount} 部
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {page === 'settings' && (() => {
            const currentSkinName =
              state.petSkins.find((s) => s.id === state.petSkinId)?.name ?? '默认'
            const syncSummaryText = state.cloudSync.syncing
              ? '同步中…'
              : state.cloudSync.lastError
                ? '同步异常'
                : state.cloudSync.enabled
                  ? state.cloudSync.lastSyncAt
                    ? `已同步 ${new Date(state.cloudSync.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
                    : '待同步'
                  : '未启用'
            const syncSummaryColor = state.cloudSync.syncing
              ? 'var(--accent-anime-text)'
              : state.cloudSync.lastError
                ? 'var(--accent-urgent-text)'
                : state.cloudSync.enabled && state.cloudSync.lastSyncAt
                  ? 'var(--status-success)'
                  : 'var(--text-muted)'
            const materialLabel =
              state.material === 'acrylic'
                ? 'Acrylic'
                : state.material === 'mica'
                  ? 'Mica'
                  : '不透明'
            const skinLabel =
              state.skin === 'mica'
                ? '晨光浅色'
                : state.skin === 'acrylic'
                  ? '深夜暗色'
                  : '暖暮夜'
            const sectionTitles: Record<Exclude<SettingsSection, 'root'>, string> = {
              pet: '桌面挂件',
              sync: '云同步',
              reminders: '提醒与免打扰',
              bangumi: 'Bangumi',
              quota: '反重力额度',
              appearance: '外观',
              data: '数据与系统'
            }

            if (settingsSection === 'root') {
              const rowBtnCls =
                'w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--ctrl-hover)] transition-colors'
              return (
                <div className="space-y-4 w-full max-w-[880px] mx-auto">
                  <h1 className="text-[16px] font-semibold">设置</h1>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                      功能与同步
                    </div>
                    <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                      <button
                        type="button"
                        onClick={() => setSettingsSection('pet')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Sparkles size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          桌面挂件
                        </span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-sub)' }}>
                          {state.widgetMode === 'pet' ? `桌宠 · ${currentSkinName}` : '悬浮球'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('sync')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Cloud size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          云同步
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: syncSummaryColor }}>
                          {syncSummaryText}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('reminders')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Bell size={15} strokeWidth={1.9} style={{ color: 'var(--accent-task-text)' }} />
                          提醒与免打扰
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                          换日 {String(state.dayBoundaryHour).padStart(2, '0')}:00 ·{' '}
                          {state.allDayReminderIntervalHours > 0 ? `${state.allDayReminderIntervalHours}h` : '关'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('bangumi')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Tv size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          Bangumi
                        </span>
                        <span
                          className="flex items-center gap-1 text-xs"
                          style={{
                            color: state.hasBangumiToken
                              ? 'var(--status-success)'
                              : state.bangumiUsername.trim()
                                ? 'var(--text-sub)'
                                : 'var(--text-muted)'
                          }}
                        >
                          {state.hasBangumiToken
                            ? '已连接'
                            : state.bangumiUsername.trim()
                              ? '已绑定'
                              : '未配置'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                      外观与系统
                    </div>
                    <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                      <button
                        type="button"
                        onClick={() => setSettingsSection('appearance')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Palette size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                          外观
                        </span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-sub)' }}>
                          {materialLabel} · {skinLabel}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('data')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Database size={15} strokeWidth={1.9} style={{ color: 'var(--accent-task-text)' }} />
                          数据与系统
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                          {state.autoLaunch ? '自启开 · ' : ''}备份 {state.backupInfo.count} 份
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 扩展功能（检测到 CLI 或已启用时直接展开，否则默认折叠） */}
                  {(() => {
                    const quotaReady = state.agyQuota.cliAvailable || state.agyQuota.enabled
                    const showQuotaRow = quotaReady || extensionsExpanded
                    return (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                          扩展功能
                        </div>
                        <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                          {!quotaReady && (
                            <button
                              type="button"
                              onClick={() => setExtensionsExpanded((v) => !v)}
                              className={rowBtnCls}
                              style={{ borderColor: 'var(--card-border)' }}
                            >
                              <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                                <Gauge size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                                扩展工具
                              </span>
                              <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                可选
                                {extensionsExpanded ? (
                                  <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                                ) : (
                                  <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                                )}
                              </span>
                            </button>
                          )}
                          {showQuotaRow && (
                            <button
                              type="button"
                              onClick={() => setSettingsSection('quota')}
                              className={rowBtnCls}
                              style={{ borderColor: 'var(--card-border)' }}
                            >
                              <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                                <Gauge size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                                反重力额度
                              </span>
                              <span
                                className="flex items-center gap-1 text-xs"
                                style={{
                                  color: state.agyQuota.enabled
                                    ? state.agyQuota.antigravityRunning
                                      ? 'var(--status-success)'
                                      : 'var(--text-sub)'
                                    : 'var(--text-muted)'
                                }}
                              >
                                {state.agyQuota.enabled
                                  ? state.agyQuota.antigravityRunning
                                    ? '运行中'
                                    : '待机'
                                  : '已关闭'}
                                <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })()}

                  {/* 调试与诊断（正式版默认隐藏，连点底栏版本号 5 次解锁） */}
                  {devToolsUnlocked && (
                    <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setShowDebugTools((v) => !v)}
                        className="w-full flex items-center justify-between text-left cursor-pointer"
                      >
                        <span className="text-[13px] font-semibold">调试与诊断</span>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {showDebugTools ? '收起 ▲' : '展开 ▼'}
                        </span>
                      </button>
                      {showDebugTools && (
                        <>
                          <div className="text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                            全屏：{state.lastFullscreen.label} · 免打扰：
                            {state.inQuietHours ? `${state.quietStart}–${state.quietEnd}` : '关'}
                            {state.deferredAlerts.length > 0 ? ` · 排队 ${state.deferredAlerts.length}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('anime', 0)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-anime)' }}
                            >
                              触发新番气泡
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('task', 0)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-task)' }}
                            >
                              触发任务气泡
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.setSideOpen(!state.sideOpen)}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              {state.sideOpen ? '收起侧边小窗' : '展开侧边小窗'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.toggleCapture()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              打开快录浮窗
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.checkFullscreenNow()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              检测全屏状态
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('anime', 5)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-spark)' }}
                            >
                              {state.pendingDelaySec > 0
                                ? `${state.pendingDelaySec}s 后触发`
                                : '5s 延迟测试'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.clearAlerts()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              恢复静息态
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const now = Date.now()
                        if (now - devTapRef.current.ts > 2000) {
                          devTapRef.current = { count: 1, ts: now }
                        } else {
                          devTapRef.current.count += 1
                          devTapRef.current.ts = now
                        }
                        if (devTapRef.current.count >= 5) {
                          devTapRef.current = { count: 0, ts: 0 }
                          setDevToolsUnlocked((v) => !v)
                        }
                      }}
                      className="text-[11px] tabular opacity-50 hover:opacity-80 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      ReminNote 2.5
                    </button>
                  </div>
                </div>
              )
            }

            return (
              <div className="space-y-4 w-full max-w-[880px] mx-auto">
                {/* 二级页统一返回头 */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsSection('root')}
                    className="ctrl-btn h-7 px-2 flex items-center gap-0.5 text-xs font-semibold shrink-0"
                  >
                    <ChevronLeft size={14} strokeWidth={2} />
                    设置
                  </button>
                  <h1 className="text-[15px] font-semibold">{sectionTitles[settingsSection]}</h1>
                </div>

                {/* 桌面挂件 */}
                {settingsSection === 'pet' && (
                  <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-sub)' }}>
                        形态
                      </span>
                      <div className="flex items-center gap-1.5 text-xs">
                        {([
                          ['bubble', '悬浮球'],
                          ['pet', '桌宠']
                        ] as [WidgetMode, string][]).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void window.reminnote.setWidgetMode(m)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.widgetMode === m ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                              color: state.widgetMode === m ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[10px] text-xs"
                      style={{ background: 'var(--ctrl-bg)' }}
                    >
                      <div className="flex flex-wrap items-center gap-3 tabular">
                        <span>
                          好感 <strong>Lv.{state.petProfile.affectionLevel}</strong>
                          <span className="ml-1" style={{ color: 'var(--text-muted)' }}>
                            ({state.petProfile.affectionXp} XP)
                          </span>
                        </span>
                        <span>
                          零食 <strong>{state.petProfile.snacks}</strong>
                        </span>
                        <span>
                          陪伴 <strong>{state.petProfile.companionDays}</strong> 天
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void window.reminnote.petFeed()}
                        className={`ctrl-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 ${
                          state.petProfile.snacks <= 0 ? 'opacity-55' : ''
                        }`}
                        data-tip="完成待办 +1 · 闪念 +1 · 追番 +2"
                      >
                        <Cookie size={12} strokeWidth={2.2} />
                        投喂
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span style={{ color: 'var(--text-sub)' }}>体型</span>
                        {([
                          ['sm', '小'],
                          ['md', '中'],
                          ['lg', '大']
                        ] as [PetScale, string][]).map(([sc, label]) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => void window.reminnote.setPetScale(sc)}
                            className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.petScale === sc ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                              color: state.petScale === sc ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {state.petSkins.find((s) => s.id === state.petSkinId)?.hasWalkSheet && (
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setPetPrefs({ patrolEnabled: !state.petPatrolEnabled })
                          }
                          className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.petPatrolEnabled ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                            color: state.petPatrolEnabled ? 'var(--accent-task-text)' : 'var(--text-muted)'
                          }}
                        >
                          巡逻：{state.petPatrolEnabled ? '开' : '关'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setPetPrefs({ chatterEnabled: !state.petChatterEnabled })
                        }
                        className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                        style={{
                          background: state.petChatterEnabled ? 'var(--accent-spark-soft)' : 'var(--ctrl-bg)',
                          color: state.petChatterEnabled ? 'var(--accent-spark-text)' : 'var(--text-muted)'
                        }}
                      >
                        闲聊：{state.petChatterEnabled ? '开' : '关'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setPetPrefs({
                            contextAwareEnabled: !state.petContextAwareEnabled
                          })
                        }
                        className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                        style={{
                          background: state.petContextAwareEnabled
                            ? 'var(--accent-anime-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.petContextAwareEnabled
                            ? 'var(--accent-anime-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        场景感知：{state.petContextAwareEnabled ? '开' : '关'}
                      </button>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span style={{ color: 'var(--text-sub)' }}>
                          皮肤（{state.petSkins.length}）
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void window.reminnote.reloadPetSkins()}
                            className="ctrl-btn px-2 py-1 text-xs flex items-center gap-1"
                          >
                            <RefreshCw size={11} strokeWidth={2} />
                            刷新
                          </button>
                          <button
                            type="button"
                            onClick={() => void window.reminnote.openFolder('pets')}
                            className="ctrl-btn px-2 py-1 text-xs flex items-center gap-1"
                          >
                            <FolderOpen size={11} strokeWidth={2} />
                            目录
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {state.petSkins.map((s) => {
                          const active = s.id === state.petSkinId
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => void window.reminnote.setPetSkin(s.id)}
                              className="p-2 rounded-[10px] flex items-center gap-2.5 text-left cursor-pointer transition-all"
                              style={{
                                background: active ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                                border: active
                                  ? '1px solid var(--accent-task)'
                                  : '1px solid var(--card-border)'
                              }}
                            >
                              <div
                                className="w-11 h-11 rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center"
                                style={{ background: 'rgba(255,255,255,0.06)' }}
                              >
                                {s.avatarUrl ? (
                                  <img
                                    src={s.avatarUrl}
                                    alt={s.name}
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <span
                                    className="text-[14px] font-semibold"
                                    style={{ color: 'var(--accent-task-text)' }}
                                  >
                                    {s.name.slice(0, 1)}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[12px] font-semibold truncate">{s.name}</div>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  {s.subtitle || (s.source === 'user' ? '自定义' : '内置')}
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* 云同步 */}
                {settingsSection === 'sync' && (
                  <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-xs font-semibold"
                        style={{
                          background: state.cloudSync.syncing
                            ? 'var(--accent-anime-soft)'
                            : state.cloudSync.lastError
                              ? 'var(--accent-urgent-soft)'
                              : state.cloudSync.enabled && state.cloudSync.lastSyncAt
                                ? 'rgba(16,185,129,0.16)'
                                : 'var(--ctrl-bg)',
                          color: syncSummaryColor
                        }}
                      >
                        {syncSummaryText}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setCloudSyncConfig({
                            enabled: !state.cloudSync.enabled,
                            mode: state.cloudSync.mode,
                            serverUrl: syncUrlDraft,
                            token: syncTokenDraft,
                            webdavUrl: webdavUrlDraft,
                            webdavUsername: webdavUserDraft,
                            webdavPassword: webdavPassDraft
                          })
                        }
                        className="px-2.5 py-1 rounded-[8px] text-xs font-semibold cursor-pointer"
                        style={{
                          background: state.cloudSync.enabled ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                          color: state.cloudSync.enabled ? '#fff' : 'var(--text-main)'
                        }}
                      >
                        {state.cloudSync.enabled ? '已启用' : '已关闭'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      {([
                        ['webdav', 'WebDAV'],
                        ['server', '自建服务器']
                      ] as ['webdav' | 'server', string][]).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => void window.reminnote.setCloudSyncConfig({ mode: m })}
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.cloudSync.mode === m ? 'var(--accent-anime-soft)' : 'var(--ctrl-bg)',
                            color: state.cloudSync.mode === m ? 'var(--accent-anime-text)' : 'var(--text-sub)'
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {state.cloudSync.lastError && (
                      <div
                        className="px-2.5 py-1.5 rounded-[8px] text-xs"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        {state.cloudSync.lastError}
                      </div>
                    )}

                    {state.cloudSync.mode === 'webdav' ? (
                      <div className="grid gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>WebDAV 地址</span>
                          <input
                            type="text"
                            value={webdavUrlDraft}
                            onChange={(e) => setWebdavUrlDraft(e.target.value)}
                            placeholder="https://dav.jianguoyun.com/dav/ReminNote"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] outline-none"
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>账号</span>
                          <input
                            type="text"
                            value={webdavUserDraft}
                            onChange={(e) => setWebdavUserDraft(e.target.value)}
                            placeholder="账号"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] outline-none"
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>应用密码</span>
                          <input
                            type={showSyncToken ? 'text' : 'password'}
                            value={webdavPassDraft}
                            onChange={(e) => setWebdavPassDraft(e.target.value)}
                            placeholder="应用密码"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] outline-none"
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowSyncToken((v) => !v)}
                            className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                          >
                            {showSyncToken ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>服务器地址</span>
                          <input
                            type="text"
                            value={syncUrlDraft}
                            onChange={(e) => setSyncUrlDraft(e.target.value)}
                            placeholder="https://sync.example.com/reminnote-sync"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] outline-none"
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>Bearer Token</span>
                          <input
                            type={showSyncToken ? 'text' : 'password'}
                            value={syncTokenDraft}
                            onChange={(e) => setSyncTokenDraft(e.target.value)}
                            placeholder="SYNC_TOKEN"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] tabular outline-none"
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowSyncToken((v) => !v)}
                            className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                          >
                            {showSyncToken ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setCloudSyncConfig({
                            mode: state.cloudSync.mode,
                            serverUrl: syncUrlDraft,
                            token: syncTokenDraft,
                            webdavUrl: webdavUrlDraft,
                            webdavUsername: webdavUserDraft,
                            webdavPassword: webdavPassDraft
                          })
                        }
                        className="ctrl-btn px-2.5 py-1 font-semibold"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        disabled={state.cloudSync.syncing || !state.cloudSync.enabled}
                        onClick={() => void window.reminnote.runCloudSyncNow()}
                        className="px-2.5 py-1 rounded-[8px] font-semibold text-white cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--accent-anime)' }}
                      >
                        {state.cloudSync.syncing ? '同步中…' : '立即同步'}
                      </button>
                      {((state.cloudSync.mode === 'server' && state.cloudSync.token) ||
                        (state.cloudSync.mode === 'webdav' &&
                          state.cloudSync.webdavUrl &&
                          state.cloudSync.webdavUsername &&
                          state.cloudSync.webdavPassword)) && (
                        <button
                          type="button"
                          onClick={() => {
                            void window.reminnote.getCloudSyncPairingCode().then((code) => {
                              if (!code) return
                              return navigator.clipboard.writeText(code).then(() => {
                                setSyncPairCopied(true)
                                setTimeout(() => setSyncPairCopied(false), 2000)
                              })
                            })
                          }}
                          className="ctrl-btn px-2.5 py-1 flex items-center gap-1 font-semibold"
                        >
                          <Copy size={12} />
                          {syncPairCopied ? '已复制' : '复制配对码'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 提醒与免打扰 */}
                {settingsSection === 'reminders' && (
                  <div className="space-y-3">
                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                          熬夜换日
                        </span>
                        <div className="flex items-center gap-1.5">
                          {[0, 3, 4, 5].map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => void window.reminnote.setDayBoundaryHour(h)}
                              className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                              style={{
                                background: state.dayBoundaryHour === h ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: state.dayBoundaryHour === h ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {String(h).padStart(2, '0')}:00
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--card-border)' }}>
                        <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                          全天复提醒
                        </span>
                        <div className="flex items-center gap-1.5">
                          {([
                            [0, '关闭'],
                            [2, '2h'],
                            [3, '3h'],
                            [4, '4h']
                          ] as [0 | 2 | 3 | 4, string][]).map(([h, label]) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() =>
                                void window.reminnote.setAllDayReminderConfig({ intervalHours: h })
                              }
                              className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                              style={{
                                background:
                                  state.allDayReminderIntervalHours === h
                                    ? 'var(--accent-task)'
                                    : 'var(--ctrl-bg)',
                                color:
                                  state.allDayReminderIntervalHours === h ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                          提前 1 天预告
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setAllDayReminderConfig({
                              evePreviewEnabled: !state.allDayEvePreviewEnabled
                            })
                          }
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.allDayEvePreviewEnabled
                              ? 'var(--accent-spark-soft)'
                              : 'var(--ctrl-bg)',
                            color: state.allDayEvePreviewEnabled
                              ? 'var(--accent-spark-text)'
                              : 'var(--text-muted)'
                          }}
                        >
                          {state.allDayEvePreviewEnabled ? '开' : '关'}
                        </button>
                      </div>
                    </div>

                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">免打扰</span>
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setQuietHours({
                              enabled: !state.quietEnabled,
                              start: state.quietStart,
                              end: state.quietEnd
                            })
                          }
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.quietEnabled ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                            color: state.quietEnabled ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.quietEnabled ? '已开启' : '已关闭'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 tabular">
                          <span style={{ color: 'var(--text-sub)' }}>开始</span>
                          <GlassTimePicker
                            value={state.quietStart}
                            onChange={(start) =>
                              void window.reminnote.setQuietHours({
                                enabled: state.quietEnabled,
                                start,
                                end: state.quietEnd
                              })
                            }
                            tip="免打扰开始时间"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 tabular">
                          <span style={{ color: 'var(--text-sub)' }}>结束</span>
                          <GlassTimePicker
                            value={state.quietEnd}
                            onChange={(end) =>
                              void window.reminnote.setQuietHours({
                                enabled: state.quietEnabled,
                                start: state.quietStart,
                                end
                              })
                            }
                            tip="免打扰结束时间"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {/* 反重力额度 */}
                {settingsSection === 'quota' && (
                  <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold flex items-center gap-1.5"
                        style={{
                          background: state.agyQuota.antigravityRunning
                            ? 'var(--accent-spark-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.antigravityRunning
                            ? 'var(--accent-spark-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{
                            background: state.agyQuota.antigravityRunning
                              ? 'var(--status-success)'
                              : 'var(--text-muted)'
                          }}
                        />
                        {state.agyQuota.antigravityRunning ? '运行中' : '待机'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setAgyQuotaPrefs({
                              enabled: !state.agyQuota.enabled
                            })
                          }
                          className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.agyQuota.enabled ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                            color: state.agyQuota.enabled ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.agyQuota.enabled ? '已启用' : '已关闭'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.refreshAgyQuota()}
                          disabled={state.agyQuota.loading}
                          className="ctrl-btn px-2.5 py-1 font-semibold flex items-center gap-1 disabled:opacity-60"
                        >
                          <RefreshCw
                            size={12}
                            strokeWidth={2}
                            className={state.agyQuota.loading ? 'animate-spin' : ''}
                          />
                          {state.agyQuota.loading ? '查询中' : '刷新'}
                        </button>
                      </div>
                    </div>

                    {state.agyQuota.lastError && (
                      <div
                        className="px-3 py-2 rounded-[8px] text-xs"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        {state.agyQuota.lastError}
                      </div>
                    )}

                    {state.agyQuota.buckets.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {state.agyQuota.buckets.map((b) => {
                          const pctColor =
                            b.remainingPct <= state.agyQuota.lowThresholdPct
                              ? 'var(--accent-urgent)'
                              : b.remainingPct <= 40
                                ? '#F59E0B'
                                : 'var(--status-success)'
                          const localReset = formatQuotaResetLocal(b.resetTime)
                          return (
                            <div
                              key={b.id}
                              className="p-2.5 rounded-[10px] space-y-1.5"
                              style={{
                                background: 'var(--ctrl-bg)',
                                border: '1px solid var(--card-border)'
                              }}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold truncate">
                                  {b.groupShort} · {b.windowLabel}
                                </span>
                                <span className="font-semibold tabular" style={{ color: pctColor }}>
                                  {b.remainingPct}%
                                </span>
                              </div>
                              <div
                                className="h-2 rounded-full overflow-hidden"
                                style={{ background: 'rgba(128,128,128,0.18)' }}
                              >
                                <div
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{
                                    width: `${Math.max(2, Math.min(100, b.remainingPct))}%`,
                                    background: pctColor
                                  }}
                                />
                              </div>
                              <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                                {b.resetTime
                                  ? `${formatQuotaCountdown(b.resetTime)}${localReset ? ` · ${localReset}` : ''}`
                                  : '已满额'}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div
                        className="px-3 py-2.5 rounded-[8px] text-xs"
                        style={{ background: 'var(--ctrl-bg)', color: 'var(--text-muted)' }}
                      >
                        暂无数据
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="flex items-center gap-1">
                        <span style={{ color: 'var(--text-sub)' }}>低阈值</span>
                        {[10, 20, 30].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() =>
                              void window.reminnote.setAgyQuotaPrefs({ lowThresholdPct: pct })
                            }
                            className="px-2 py-1 rounded-[7px] font-semibold tabular cursor-pointer"
                            style={{
                              background:
                                state.agyQuota.lowThresholdPct === pct
                                  ? 'var(--accent-task)'
                                  : 'var(--ctrl-bg)',
                              color:
                                state.agyQuota.lowThresholdPct === pct ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyLow: !state.agyQuota.notifyLow
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyLow
                            ? 'var(--accent-task-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyLow
                            ? 'var(--accent-task-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        低额：{state.agyQuota.notifyLow ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyReset: !state.agyQuota.notifyReset
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyReset
                            ? 'var(--accent-spark-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyReset
                            ? 'var(--accent-spark-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        重置：{state.agyQuota.notifyReset ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyUrgent: !state.agyQuota.notifyUrgent
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyUrgent
                            ? 'var(--accent-urgent-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyUrgent
                            ? 'var(--accent-urgent-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        紧急：{state.agyQuota.notifyUrgent ? '开' : '关'}
                      </button>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div style={{ color: 'var(--text-sub)' }}>agy CLI</div>
                      <div className="flex items-center gap-2">
                        <code
                          className="flex-1 px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {state.agyQuota.cliPath || '未检测到 agy.exe'}
                        </code>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.detectAgyCliPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          识别
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.pickAgyCliPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          选择
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 外观 */}
                {settingsSection === 'appearance' && (
                  <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>材质</span>
                      <div className="flex items-center gap-1.5">
                        {([
                          ['acrylic', 'Acrylic'],
                          ['mica', 'Mica'],
                          ['none', '不透明']
                        ] as [GlassMaterial, string][]).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void window.reminnote.setMaterial(m)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.material === m ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                              color: state.material === m ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>配色</span>
                      <div className="flex items-center gap-1.5">
                        {([
                          ['mica', '晨光浅色'],
                          ['acrylic', '深夜暗色'],
                          ['dusk', '暖暮夜']
                        ] as [SkinId, string][]).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => void window.reminnote.setSkin(id)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.skin === id ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                              color: state.skin === id ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>通透度</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={30}
                          max={75}
                          value={state.opacity}
                          onChange={(e) => void window.reminnote.setOpacity(Number(e.target.value))}
                          className="w-40 cursor-pointer"
                          style={{ accentColor: 'var(--accent-task)' }}
                        />
                        <span className="tabular font-semibold w-9 text-right">{state.opacity}%</span>
                      </div>
                    </div>

                    {!state.windowsTransparencyEnabled && state.material !== 'none' && (
                      <div
                        className="p-2.5 rounded-[8px] flex flex-wrap items-center justify-between gap-2"
                        style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                      >
                        <span>系统透明效果已关闭</span>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openTransparencySettings()}
                          className="px-2.5 py-1 rounded-[6px] font-semibold text-white cursor-pointer shrink-0"
                          style={{ background: 'var(--accent-anime)' }}
                        >
                          去开启
                        </button>
                      </div>
                    )}
                    {state.materialError && (
                      <div style={{ color: 'var(--accent-anime-text)' }}>
                        {state.materialError}
                      </div>
                    )}
                  </div>
                )}

                {/* 数据与系统 */}
                {settingsSection === 'bangumi' && (
                  <div className="space-y-3.5 text-xs">
                    <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold">账号同步</span>
                        <span style={{ color: state.hasBangumiToken ? 'var(--status-success)' : 'var(--text-muted)' }}>
                          {state.hasBangumiToken ? '已连接' : '仅公开收藏'}
                        </span>
                      </div>
                      {bgmConfigHint && (
                        <div
                          className="px-2.5 py-1.5 rounded-[8px] font-medium"
                          style={{ background: 'var(--ctrl-bg)', color: 'var(--accent-spark)' }}
                        >
                          {bgmConfigHint}
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={bgmUserInput}
                          onChange={(e) => setBgmUserInput(e.target.value)}
                          placeholder="用户名 / UID"
                          className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                          style={{
                            background: 'var(--ctrl-bg)',
                            borderColor: 'var(--card-border)',
                            color: 'var(--text-main)'
                          }}
                        />
                        <input
                          type="password"
                          value={bgmTokenInput}
                          onChange={(e) => setBgmTokenInput(e.target.value)}
                          placeholder={state.hasBangumiToken ? '已保存' : 'Access Token（可选）'}
                          className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                          style={{
                            background: 'var(--ctrl-bg)',
                            borderColor: 'var(--card-border)',
                            color: 'var(--text-main)'
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>同步分类</span>
                        {SYNC_TYPE_OPTIONS.map((opt) => {
                          const active = state.bangumiSyncTypes.includes(opt.id)
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => toggleSyncType(opt.id)}
                              className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                              style={{
                                background: active ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: active ? '#fff' : 'var(--text-sub)'
                              }}
                            >
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void window.reminnote.saveBangumiConfig({
                              username: bgmUserInput,
                              token: bgmTokenInput || undefined,
                              syncTypes: state.bangumiSyncTypes
                            })
                            setBgmTokenInput('')
                            if (bgmUserInput.trim() || bgmTokenInput.trim() || state.hasBangumiToken) {
                              setBgmConfigHint(null)
                            }
                          }}
                          className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                          style={{ background: 'var(--accent-anime)' }}
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          disabled={bgmSyncing}
                          onClick={() => void handleSyncWatching()}
                          className="ctrl-btn px-3 py-1.5 font-semibold disabled:opacity-60"
                        >
                          {bgmSyncing ? '同步中…' : '立即同步'}
                        </button>
                        {state.hasBangumiToken && (
                          <button
                            type="button"
                            onClick={() =>
                              void window.reminnote.saveBangumiConfig({
                                username: bgmUserInput,
                                clearToken: true
                              })
                            }
                            className="ctrl-btn px-3 py-1.5 font-semibold"
                          >
                            清除 Token
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openExternalUrl('https://next.bgm.tv/demo/access-token')}
                          className="ctrl-btn px-2.5 py-1.5 font-semibold flex items-center gap-1 ml-auto"
                        >
                          <ExternalLink size={12} strokeWidth={1.75} />
                          获取 Token
                        </button>
                      </div>
                      {state.bangumiSyncProgress && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold truncate">{state.bangumiSyncProgress.stage}</span>
                            <span className="tabular shrink-0" style={{ color: 'var(--text-sub)' }}>
                              {state.bangumiSyncProgress.percent}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--ctrl-bg)' }}>
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${state.bangumiSyncProgress.percent}%`,
                                background: state.bangumiSyncProgress.active
                                  ? 'var(--accent-spark)'
                                  : state.bangumiSyncProgress.percent >= 100
                                    ? 'var(--status-success)'
                                    : 'var(--accent-anime)'
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2">
                      <div className="text-[13px] font-semibold">外部播放器 (Kazumi)</div>
                      <div className="flex items-center gap-2">
                        <code
                          className="flex-1 px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {!state.kazumiPath
                            ? '未配置（网页打开）'
                            : state.kazumiPath.startsWith('msix:')
                              ? `MSIX · ${state.kazumiPath.slice(5)}`
                              : state.kazumiPath}
                        </code>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.detectKazumiPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          识别
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.pickKazumiPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          选择
                        </button>
                        {state.kazumiPath && (
                          <button
                            type="button"
                            onClick={() => void window.reminnote.clearKazumiPath()}
                            className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setDesktopProxyExpanded((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="text-[13px] font-semibold">自定义反代</span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{
                              background: hasDesktopProxy ? 'var(--accent-anime-soft)' : 'var(--ctrl-bg)',
                              color: hasDesktopProxy ? 'var(--accent-anime-text)' : 'var(--text-muted)'
                            }}
                          >
                            {hasDesktopProxy ? '已配置' : '默认直连'}
                          </span>
                          {desktopProxyExpanded ? (
                            <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                          ) : (
                            <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                          )}
                        </span>
                      </button>

                      {desktopProxyExpanded && (
                        <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--card-border)' }}>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            <input
                              type="url"
                              value={proxyApiDraft}
                              onChange={(e) => setProxyApiDraft(e.target.value)}
                              placeholder="API 反代 https://.../bgm-api"
                              className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyWebDraft}
                              onChange={(e) => setProxyWebDraft(e.target.value)}
                              placeholder="网页反代 https://.../bgm"
                              className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyImgDraft}
                              onChange={(e) => setProxyImgDraft(e.target.value)}
                              placeholder="封面反代 https://.../bgm-img"
                              className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyMapDraft}
                              onChange={(e) => setProxyMapDraft(e.target.value)}
                              placeholder="放送表反代 https://.../schedule-map"
                              className="px-2.5 py-1.5 rounded-[8px] border outline-none"
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void window.reminnote.saveEndpointsConfig({}).then(() => {
                                  setProxyApiDraft('')
                                  setProxyWebDraft('')
                                  setProxyImgDraft('')
                                  setProxyMapDraft('')
                                  setHasDesktopProxy(false)
                                })
                              }}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              恢复默认
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void window.reminnote
                                  .saveEndpointsConfig({
                                    bangumiApiProxyBase: proxyApiDraft,
                                    bangumiWebProxyBase: proxyWebDraft,
                                    bangumiImgProxyPrefix: proxyImgDraft,
                                    bangumiScheduleMapUrl: proxyMapDraft
                                  })
                                  .then((saved) => {
                                    setProxyApiDraft(saved.bangumiApiProxyBase || '')
                                    setProxyWebDraft(saved.bangumiWebProxyBase || '')
                                    setProxyImgDraft(saved.bangumiImgProxyPrefix || '')
                                    setProxyMapDraft(saved.bangumiScheduleMapUrl || '')
                                    setHasDesktopProxy(
                                      Boolean(
                                        saved.bangumiApiProxyBase ||
                                          saved.bangumiWebProxyBase ||
                                          saved.bangumiImgProxyPrefix ||
                                          saved.bangumiScheduleMapUrl
                                      )
                                    )
                                  })
                              }}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-anime)' }}
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {settingsSection === 'data' && (
                  <div className="space-y-3">
                    <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2.5 text-xs">
                      <div className="flex justify-between items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>开机自启</span>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.setAutoLaunch(!state.autoLaunch)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{
                            background: state.autoLaunch ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                            color: state.autoLaunch ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.autoLaunch ? '已开启' : '未开启'}
                        </button>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>快录热键</span>
                        <span className="tabular font-semibold">
                          {state.hotkey}（{state.hotkeyRegistered ? '已注册' : '被占用'}）
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>自动备份</span>
                        <span className="tabular font-semibold">
                          {state.backupInfo.count} 份
                          {state.backupInfo.lastBackupFile ? ` · ${state.backupInfo.lastBackupFile}` : ''}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div style={{ color: 'var(--text-sub)' }}>数据目录</div>
                        <code
                          className="block px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {state.dataDir}
                        </code>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void window.reminnote.runBackupNow()}
                          className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                          style={{ background: 'var(--accent-spark)' }}
                        >
                          立即备份
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('data')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          数据
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('notes')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          笔记
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('attachments')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          附件
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('backups')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          备份
                        </button>
                      </div>
                    </div>

                    {/* 可折叠：本地 HTTP 接口 */}
                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setBridgeExpanded((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 font-semibold text-[13px]">
                          <Link2 size={14} strokeWidth={2} style={{ color: 'var(--accent-task-text)' }} />
                          本地 HTTP 接口
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular"
                            style={{
                              background: state.localBridge.running
                                ? 'rgba(16,185,129,0.16)'
                                : state.localBridge.error
                                  ? 'var(--accent-urgent-soft)'
                                  : 'var(--ctrl-bg)',
                              color: state.localBridge.running
                                ? 'var(--status-success)'
                                : state.localBridge.error
                                  ? 'var(--accent-urgent-text)'
                                  : 'var(--text-muted)'
                            }}
                          >
                            {state.localBridge.running
                              ? `:${state.localBridge.port}`
                              : state.localBridge.error
                                ? '异常'
                                : '未启用'}
                          </span>
                          {bridgeExpanded ? (
                            <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                          ) : (
                            <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                          )}
                        </span>
                      </button>

                      {bridgeExpanded && (
                        <div className="space-y-3 pt-1 border-t" style={{ borderColor: 'var(--card-border)' }}>
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: 'var(--text-sub)' }}>状态</span>
                            <button
                              type="button"
                              onClick={() =>
                                void window.reminnote.setLocalBridgeConfig({
                                  enabled: !state.localBridge.enabled
                                })
                              }
                              className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                              style={{
                                background: state.localBridge.enabled ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: state.localBridge.enabled ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {state.localBridge.enabled ? '已启用' : '已关闭'}
                            </button>
                          </div>
                          {state.localBridge.error && (
                            <div
                              className="px-2.5 py-1.5 rounded-[8px]"
                              style={{
                                background: 'var(--accent-urgent-soft)',
                                color: 'var(--accent-urgent-text)'
                              }}
                            >
                              {state.localBridge.error}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <span style={{ color: 'var(--text-sub)' }}>端口</span>
                            <input
                              type="number"
                              min={1024}
                              max={65535}
                              value={bridgePortDraft}
                              onChange={(e) => setBridgePortDraft(e.target.value)}
                              className="w-24 px-2 py-1 rounded-[7px] tabular outline-none"
                              style={{
                                background: 'var(--ctrl-bg)',
                                border: '1px solid var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const p = Number(bridgePortDraft)
                                if (Number.isInteger(p) && p >= 1024 && p <= 65535) {
                                  void window.reminnote.setLocalBridgeConfig({ port: p })
                                }
                              }}
                              className="ctrl-btn px-2.5 py-1 font-semibold"
                            >
                              应用
                            </button>
                          </div>
                          <div className="space-y-1">
                            <div style={{ color: 'var(--text-sub)' }}>Bearer Token</div>
                            <div className="flex items-center gap-2">
                              <code
                                className="flex-1 px-2 py-1 rounded break-all tabular"
                                style={{ background: 'var(--ctrl-bg)' }}
                              >
                                {state.localBridge.token
                                  ? showBridgeToken
                                    ? state.localBridge.token
                                    : `${state.localBridge.token.slice(0, 6)}••••••••••••••••${state.localBridge.token.slice(-4)}`
                                  : '启用后生成'}
                              </code>
                              {state.localBridge.token && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setShowBridgeToken((v) => !v)}
                                    className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                                    title={showBridgeToken ? '隐藏' : '显示'}
                                  >
                                    {showBridgeToken ? <EyeOff size={12} /> : <Eye size={12} />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(state.localBridge.token).then(() => {
                                        setBridgeCopied(true)
                                        setTimeout(() => setBridgeCopied(false), 1800)
                                      })
                                    }}
                                    className="ctrl-btn px-2.5 py-1 flex items-center gap-1 font-semibold shrink-0"
                                  >
                                    <Copy size={12} />
                                    {bridgeCopied ? '已复制' : '复制'}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => void window.reminnote.regenerateLocalBridgeToken()}
                                className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                              >
                                重置
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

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
