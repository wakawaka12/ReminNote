import React, { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Repeat,
  RotateCcw
} from 'lucide-react'
import {
  compareTasksByLogicalTime,
  formatTaskTimeLabel,
  formatWorkDateLabel,
  shiftWorkDate
} from '@shared/date'
import { computeSubReadySlot, getNextSubReadyTimestamp } from '@shared/anime'
import type { AnimeItem, TaskItem } from '@shared/types'
import { MobileDatePickerButton } from './MobilePickers'
import { AttachmentThumb } from './AttachmentThumb'

type Props = {
  todayWorkDate: string
  selectedDate: string
  dayBoundaryHour: number
  tasks: TaskItem[]
  anime?: AnimeItem[]
  onOpenAnimeTab?: () => void
  syncing: boolean
  lastSyncAt: number | null
  lastSyncError: string | null
  syncEnabled: boolean
  onSelectDate: (date: string) => void
  onToggleTask: (id: string) => Promise<void>
  onEditTask: (task: TaskItem) => void
  onDeferTask: (id: string) => Promise<void>
  onDeferAllOverdue: () => Promise<void>
  onSyncNow: () => Promise<void>
  onPreviewImage: (url: string) => void
}

const WEEK_SHORT = ['日', '一', '二', '三', '四', '五', '六']

export function ScheduleTab({
  todayWorkDate,
  selectedDate,
  dayBoundaryHour,
  tasks,
  anime = [],
  onOpenAnimeTab,
  syncing,
  lastSyncAt,
  lastSyncError,
  syncEnabled,
  onSelectDate,
  onToggleTask,
  onEditTask,
  onDeferTask,
  onDeferAllOverdue,
  onSyncNow,
  onPreviewImage
}: Props) {
  const [overdueExpanded, setOverdueExpanded] = useState(false)

  const countsByDate = useMemo(() => {
    const map = new Map<string, { open: number; oneOffOpen: number; done: number }>()
    for (const t of tasks) {
      if (t.status === 'dismissed') continue
      const cur = map.get(t.workDate) ?? { open: 0, oneOffOpen: 0, done: 0 }
      if (t.status === 'open') {
        cur.open += 1
        if (t.repeatRule === 'none') cur.oneOffOpen += 1
      } else if (t.status === 'done') {
        cur.done += 1
      }
      map.set(t.workDate, cur)
    }
    return map
  }, [tasks])

  const weekDates = useMemo(() => {
    const d = dayjs(selectedDate)
    const diff = (d.day() + 6) % 7 // 周一作为一周起点
    const monday = d.subtract(diff, 'day')
    return Array.from({ length: 7 }, (_, i) => monday.add(i, 'day').format('YYYY-MM-DD'))
  }, [selectedDate])

  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'open' && t.workDate < todayWorkDate)
        .sort((a, b) => a.workDate.localeCompare(b.workDate)),
    [tasks, todayWorkDate]
  )

  const dayTasks = useMemo(
    () => tasks.filter((t) => t.workDate === selectedDate && t.status !== 'dismissed'),
    [tasks, selectedDate]
  )

  const allDayTasks = useMemo(
    () =>
      dayTasks
        .filter((t) => t.kind === 'anytime')
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'open' ? -1 : 1
          if (a.urgent !== b.urgent) return a.urgent ? -1 : 1
          return a.createdAt - b.createdAt
        }),
    [dayTasks]
  )

  const timedTasks = useMemo(
    () =>
      dayTasks
        .filter((t) => t.kind !== 'anytime')
        .sort((a, b) => compareTasksByLogicalTime(a, b, dayBoundaryHour)),
    [dayTasks, dayBoundaryHour]
  )

  const openCount = dayTasks.filter((t) => t.status === 'open').length
  const doneCount = dayTasks.filter((t) => t.status === 'done').length
  const todayAnime = useMemo(() => {
    const now = new Date()
    const limit = now.getTime() + 24 * 3_600_000
    return anime
      .filter((a) => a.collectionStatus === 'watching' && a.mode === 'airing')
      .map((a) => {
        const ts = getNextSubReadyTimestamp(a, now)
        return ts && ts <= limit ? { a, ts } : null
      })
      .filter((x): x is { a: AnimeItem; ts: number } => x !== null)
      .sort((x, y) => x.ts - y.ts)
  }, [anime])

  return (
    <div className="px-4 pt-3 pb-24 space-y-3.5 max-w-lg mx-auto">
      {/* 顶部标题与同步状态 */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">日程</h1>
          <div className="text-xs tabular mt-0.5" style={{ color: 'var(--text-sub)' }}>
            {formatWorkDateLabel(todayWorkDate)}
          </div>
        </div>
        {syncEnabled && (
          <button
            type="button"
            onClick={() => void onSyncNow()}
            disabled={syncing}
            className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold btn-press"
            style={{
              background: lastSyncError ? 'var(--urgent-soft)' : 'var(--surface)',
              color: lastSyncError ? 'var(--urgent)' : 'var(--text-sub)',
              border: '1px solid var(--border)'
            }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            {syncing
              ? '同步中'
              : lastSyncError
                ? '同步重试'
                : lastSyncAt
                  ? `${dayjs(lastSyncAt).format('HH:mm')}`
                  : '同步'}
          </button>
        )}
      </div>

      {/* 今日新番快捷条（追番为核心主线） */}
      {todayAnime.length > 0 ? (
        <button
          type="button"
          onClick={() => onOpenAnimeTab?.()}
          className="w-full card px-3.5 py-2.5 flex items-center justify-between gap-2 text-left btn-press"
          style={{ borderLeft: '3.5px solid var(--anime)' }}
        >
          <span className="text-xs font-semibold truncate">
            今日新番：{todayAnime[0].a.title}
            {todayAnime.length > 1 ? ` 等 ${todayAnime.length} 部` : ''}
          </span>
          <span className="text-[11px] font-semibold tabular shrink-0" style={{ color: 'var(--anime)' }}>
            {computeSubReadySlot(todayAnime[0].a.weekday, todayAnime[0].a.airTime, todayAnime[0].a.subOffsetMin).readyTime} ›
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onOpenAnimeTab?.()}
          className="w-full card px-3.5 py-2 flex items-center justify-between gap-2 text-left btn-press"
          style={{ borderLeft: '3.5px solid var(--anime)' }}
        >
          <span className="text-xs font-semibold" style={{ color: 'var(--anime)' }}>
            追番雷达
          </span>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            今日无新番 · 查看全部 ›
          </span>
        </button>
      )}

      {/* 周日期选择器 */}
      <div className="card p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold tabular">{dayjs(selectedDate).format('YYYY年M月')}</span>
            {selectedDate !== todayWorkDate && (
              <button
                type="button"
                onClick={() => onSelectDate(todayWorkDate)}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold flex items-center gap-1"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <RotateCcw size={10} />
                今天
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSelectDate(shiftWorkDate(selectedDate, -7))}
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
              aria-label="上一周"
            >
              <ChevronLeft size={16} />
            </button>
            <MobileDatePickerButton
              value={selectedDate}
              todayDate={todayWorkDate}
              onChange={onSelectDate}
              displayMode="short"
              className="h-8 px-2.5 rounded-lg text-xs font-medium"
            />
            <button
              type="button"
              onClick={() => onSelectDate(shiftWorkDate(selectedDate, 7))}
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
              aria-label="下一周"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1">
          {weekDates.map((d) => {
            const dj = dayjs(d)
            const active = d === selectedDate
            const isToday = d === todayWorkDate
            const c = countsByDate.get(d)
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDate(d)}
                className="py-1.5 rounded-xl flex flex-col items-center gap-0.5 btn-press"
                style={{
                  background: active
                    ? 'var(--accent)'
                    : isToday
                      ? 'var(--accent-soft)'
                      : 'transparent',
                  color: active ? 'var(--on-accent)' : isToday ? 'var(--accent)' : 'var(--text)'
                }}
              >
                <span className="text-[11px] opacity-80">{WEEK_SHORT[dj.day()]}</span>
                <span className="text-[14px] font-bold tabular leading-tight">{dj.date()}</span>
                <span className="h-1.5 flex items-center">
                  {c && c.oneOffOpen > 0 ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: active ? '#fff' : 'var(--accent)' }}
                    />
                  ) : c && c.open > 0 ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full opacity-45"
                      style={{ background: active ? '#fff' : 'var(--text-muted)' }}
                    />
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 逾期未完兜底折叠卡 */}
      {overdueTasks.length > 0 && selectedDate === todayWorkDate && (
        <div
          className="card p-3 space-y-2"
          style={{ borderColor: 'rgba(220, 38, 38, 0.25)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOverdueExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-sm font-semibold"
              style={{ color: 'var(--urgent)' }}
            >
              <AlertCircle size={15} />
              <span>逾期未完 {overdueTasks.length} 项</span>
              <span className="text-xs opacity-75">{overdueExpanded ? '▲' : '▼'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onDeferAllOverdue()}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold"
              style={{ background: 'var(--urgent-soft)', color: 'var(--urgent)' }}
            >
              全部移至今天
            </button>
          </div>
          {overdueExpanded && (
            <div className="space-y-1.5 pt-1">
              {overdueTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-sm"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{t.title}</div>
                    <div className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                      {t.workDate}
                      {t.startTime ? ` · ${t.startTime}` : ' · 全天'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeferTask(t.id)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
                    style={{ background: 'var(--surface)', color: 'var(--accent)' }}
                  >
                    移至今天
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 当前日期摘要 */}
      <div className="flex items-center justify-between px-0.5">
        <div className="text-sm font-bold tabular">
          {formatWorkDateLabel(selectedDate)}
          {selectedDate === todayWorkDate
            ? ' · 今天'
            : selectedDate > todayWorkDate
              ? ' · 未来计划'
              : ' · 历史记录'}
        </div>
        <div className="text-xs tabular" style={{ color: 'var(--text-sub)' }}>
          待办 {openCount} · 完成 {doneCount}
        </div>
      </div>

      {/* 全天计划 */}
      {allDayTasks.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold px-0.5" style={{ color: 'var(--text-sub)' }}>
            全天计划
          </div>
          {allDayTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              dayBoundaryHour={dayBoundaryHour}
              onToggle={onToggleTask}
              onEdit={onEditTask}
              onPreviewImage={onPreviewImage}
            />
          ))}
        </div>
      )}

      {/* 时间轴 */}
      <div className="space-y-2">
        {allDayTasks.length > 0 && timedTasks.length > 0 && (
          <div className="text-xs font-semibold px-0.5" style={{ color: 'var(--text-sub)' }}>
            时间轴
          </div>
        )}
        {timedTasks.length === 0 && allDayTasks.length === 0 ? (
          <div
            className="card p-6 text-center text-sm"
            style={{ color: 'var(--text-muted)' }}
          >
            暂无计划
          </div>
        ) : (
          timedTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              dayBoundaryHour={dayBoundaryHour}
              onToggle={onToggleTask}
              onEdit={onEditTask}
              onPreviewImage={onPreviewImage}
            />
          ))
        )}
      </div>
    </div>
  )
}

function TaskCard({
  task,
  dayBoundaryHour,
  onToggle,
  onEdit,
  onPreviewImage
}: {
  task: TaskItem
  dayBoundaryHour: number
  onToggle: (id: string) => Promise<void>
  onEdit: (task: TaskItem) => void
  onPreviewImage: (url: string) => void
}) {
  const done = task.status === 'done'
  const timeText = formatTaskTimeLabel(task.kind, task.startTime, task.endTime, dayBoundaryHour)

  return (
    <div
      onClick={() => onEdit(task)}
      className="card p-3 flex items-center gap-3 btn-press"
      style={{
        opacity: done ? 0.56 : 1,
        borderLeft: task.urgent && !done ? '3.5px solid var(--urgent)' : '3.5px solid var(--accent)'
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void onToggle(task.id)
        }}
        className="w-10 h-10 -ml-2 -my-1.5 flex items-center justify-center shrink-0"
        aria-label={done ? '标为未完成' : '标为已完成'}
      >
        <span
          className="w-6 h-6 rounded-full flex items-center justify-center transition-colors"
          style={{
            background: done ? 'var(--ok)' : 'transparent',
            border: done ? '2px solid var(--ok)' : task.urgent ? '2px solid var(--urgent)' : '2px solid var(--border-strong)',
            color: 'var(--on-accent)'
          }}
        >
          {done && <Check size={14} strokeWidth={3} />}
        </span>
      </button>

      <div className="flex-1 min-w-0">
        <div
          className={`text-[15px] font-semibold leading-snug break-words ${done ? 'line-through' : ''}`}
        >
          {task.title}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] tabular">
          <span
            className="flex items-center gap-0.5 font-medium"
            style={{ color: task.urgent && !done ? 'var(--urgent)' : 'var(--text-sub)' }}
          >
            <Clock size={11} />
            {timeText}
          </span>
          {task.repeatRule !== 'none' && (
            <span
              className="px-1.5 py-0.5 rounded-md font-semibold flex items-center gap-0.5"
              style={{ background: 'var(--anime-soft)', color: 'var(--anime)' }}
            >
              <Repeat size={10} />
              {task.repeatRule === 'daily'
                ? '每天'
                : task.repeatRule === 'weekday'
                  ? '工作日'
                  : '每周'}
            </span>
          )}
          {task.urgent && (
            <span
              className="px-1.5 py-0.5 rounded-md font-semibold"
              style={{ background: 'var(--urgent-soft)', color: 'var(--urgent)' }}
            >
              紧急
            </span>
          )}
        </div>
      </div>

      {task.imagePath && (
        <AttachmentThumb fileName={task.imagePath} className="w-11 h-11" onPreview={onPreviewImage} />
      )}
    </div>
  )
}
