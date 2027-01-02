import { useRef } from 'react'
import { Check, Maximize2, PanelLeftClose, PanelRightClose, Plus, RefreshCw } from 'lucide-react'
import { formatQuotaCountdown, formatQuotaResetLocal } from '@shared/agyQuota'
import {
  computeSubReadySlot,
  selectActiveBacklogAnime,
  selectTodayAiringAnime
} from '@shared/anime'
import {
  compareTasksByLogicalTime,
  formatRelativeSparkTime,
  formatTaskTimeLabel,
  formatWorkDateLabel
} from '@shared/date'
import type { AppState, TaskRepeatRule } from '@shared/types'
import { AnimePoster } from './posters'

const REPEAT_TEXT: Record<TaskRepeatRule, string> = {
  none: '',
  daily: '每天',
  weekday: '工作日',
  weekly: '每周'
}

export function SideWindowView({ state }: { state: AppState }): React.JSX.Element {
  const dragStartX = useRef<number | null>(null)
  const openTodayCount = state.todayTasks.filter((t) => t.status === 'open').length
  const doneTodayCount = state.todayTasks.filter((t) => t.status === 'done').length
  const watchingCount = state.anime.filter((a) => a.collectionStatus === 'watching').length
  const todayAiring = selectTodayAiringAnime(
    state.anime,
    state.todayWorkDate,
    state.dayBoundaryHour
  )
  const activeBacklogAll = selectActiveBacklogAnime(state.anime)
  const pinnedBacklogCount = activeBacklogAll.filter((a) => a.pinned).length
  const activeBacklog = activeBacklogAll.slice(0, Math.min(6, Math.max(2, pinnedBacklogCount)))

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).closest('button')) return
    dragStartX.current = e.clientX
  }

  const activeDock = state.widgetMode === 'pet' ? state.petDock : state.bubbleDock

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (dragStartX.current === null) return
    const dx = e.clientX - dragStartX.current
    dragStartX.current = null
    if (activeDock === 'left' ? dx < -64 : dx > 64) {
      void window.reminnote.setSideOpen(false)
    }
  }

  const collapseTip =
    state.widgetMode === 'pet' ? '收起侧边小窗' : '收起为半藏气泡'
  const dragTip =
    state.widgetMode === 'pet'
      ? '向侧边拖动超过 64px 可收起侧边小窗'
      : activeDock === 'left'
        ? '向左拖动超过 64px 可收起为半藏气泡'
        : '向右拖动超过 64px 可收起为半藏气泡'

  return (
    <div
      className={`w-full h-full p-3.5 flex flex-col gap-3 overflow-hidden select-none native-glass-tint ${
        state.material === 'none' ? 'glass-surface rounded-[14px]' : ''
      }`}
    >
      {/* 顶栏（向边缘拖或点收起按钮关闭侧边小窗） */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing"
        data-tip={dragTip}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[16px] font-semibold whitespace-nowrap">
            {formatWorkDateLabel(state.todayWorkDate)}
          </span>
          <span
            className="px-2 py-0.5 rounded-full text-xs tabular whitespace-nowrap"
            style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
          >
            {String(state.dayBoundaryHour).padStart(2, '0')}:00 换日
          </span>
        </div>
        <div className="flex items-center gap-1 app-no-drag">
          <button
            type="button"
            onClick={() => void window.reminnote.setSideOpen(false)}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip={collapseTip}
            aria-label={collapseTip}
          >
            {activeDock === 'left' ? (
              <PanelLeftClose size={14} strokeWidth={1.75} />
            ) : (
              <PanelRightClose size={14} strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={() => void window.reminnote.openMainWindow('schedule')}
            className="ctrl-btn w-7 h-7 flex items-center justify-center"
            data-tip="打开主窗口"
            aria-label="打开主窗口"
          >
            <Maximize2 size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* 紧凑 3 列概览 */}
      <div className="grid grid-cols-3 gap-1.5 shrink-0">
        <div className="glass-card px-2.5 py-2 text-center">
          <div className="text-[15px] font-semibold tabular" style={{ color: 'var(--accent-task-text)' }}>
            {openTodayCount}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            待办
          </div>
        </div>
        <div className="glass-card px-2.5 py-2 text-center">
          <div className="text-[15px] font-semibold tabular" style={{ color: 'var(--status-success)' }}>
            {doneTodayCount}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            已完成
          </div>
        </div>
        <div className="glass-card px-2.5 py-2 text-center">
          <div className="text-[15px] font-semibold tabular" style={{ color: 'var(--accent-anime-text)' }}>
            {watchingCount}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            在看番
          </div>
        </div>
      </div>

      {/* 中间滚动列表 */}
      <div className="flex-1 overflow-y-auto soft-scroll space-y-3 pr-0.5">
        {state.agyQuota.enabled && (() => {
          const agy = state.agyQuota
          const grouped = new Map<string, typeof agy.buckets>()
          for (const b of agy.buckets) {
            const list = grouped.get(b.groupShort) ?? []
            list.push(b)
            grouped.set(b.groupShort, list)
          }
          const barColor = (pct: number): string =>
            pct <= agy.lowThresholdPct
              ? 'var(--accent-urgent)'
              : pct <= 40
                ? '#F59E0B'
                : 'var(--status-success)'
          return (
            <div className="glass-card bar-left bar-spark p-2.5 pl-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void window.reminnote.openMainWindow('settings')}
                  className="flex items-center gap-1.5 min-w-0 cursor-pointer hover:opacity-85"
                  data-tip="仅在 Antigravity 运行时每 5 分钟自动检测，未运行时暂停轮询（点击查看详情）"
                >
                  <span className="text-xs font-semibold whitespace-nowrap">反重力额度</span>
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap"
                    style={{
                      background: agy.antigravityRunning ? 'var(--accent-spark-soft)' : 'var(--ctrl-bg)',
                      color: agy.antigravityRunning ? 'var(--accent-spark-text)' : 'var(--text-muted)'
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{
                        background: agy.antigravityRunning ? 'var(--status-success)' : 'var(--text-muted)'
                      }}
                    />
                    {agy.antigravityRunning ? '运行中' : '待机'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.refreshAgyQuota()}
                  disabled={agy.loading}
                  className="ctrl-btn w-6 h-6 flex items-center justify-center shrink-0 disabled:opacity-60"
                  data-tip="手动刷新反重力额度"
                  aria-label="手动刷新反重力额度"
                >
                  <RefreshCw size={12} strokeWidth={2} className={agy.loading ? 'animate-spin' : ''} />
                </button>
              </div>

              {grouped.size === 0 ? (
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {agy.loading
                    ? '正在查询额度...'
                    : agy.lastError || '暂无数据'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {Array.from(grouped.entries()).map(([groupName, items]) => (
                    <div key={groupName} className="space-y-1">
                      <div className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-sub)' }}>
                        {groupName}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {items.map((b) => {
                          const localReset = formatQuotaResetLocal(b.resetTime)
                          const tip = b.resetTime
                            ? `${b.groupShort} ${b.windowLabel}：剩 ${b.remainingPct}% · ${formatQuotaCountdown(b.resetTime)}${localReset ? ` (${localReset})` : ''}`
                            : `${b.groupShort} ${b.windowLabel}：满额 100%`
                          return (
                            <div key={b.id} className="space-y-0.5 min-w-0" data-tip={tip}>
                              <div className="flex items-center justify-between text-[10px] tabular">
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {b.window === 'weekly' ? '周' : b.windowLabel}
                                </span>
                                <span className="font-semibold" style={{ color: barColor(b.remainingPct) }}>
                                  {b.remainingPct}%
                                </span>
                              </div>
                              <div
                                className="h-1.5 rounded-full overflow-hidden"
                                style={{ background: 'var(--ctrl-bg)' }}
                              >
                                <div
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{
                                    width: `${Math.max(2, Math.min(100, b.remainingPct))}%`,
                                    background: barColor(b.remainingPct)
                                  }}
                                />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })()}

        {state.overdueTasks.length > 0 && (
          <div className="glass-card bar-left bar-task p-2.5 pl-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold" style={{ color: 'var(--accent-task-text)' }}>
                昨日未完 · {state.overdueTasks.length} 条
              </div>
              <div className="text-xs truncate" style={{ color: 'var(--text-sub)' }}>
                {state.overdueTasks[0].title}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void window.reminnote.deferAllOverdueToToday()}
              className="ctrl-btn px-2.5 py-1 text-xs font-semibold shrink-0"
            >
              顺延今天
            </button>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-[13px] font-semibold">今日计划</div>
          {state.todayTasks.length === 0 ? (
            <div className="glass-card p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              今日暂无计划
            </div>
          ) : (
            state.todayTasks
              .slice()
              .sort((a, b) => compareTasksByLogicalTime(a, b, state.dayBoundaryHour))
              .map((t) => {
              const done = t.status === 'done'
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void window.reminnote.toggleTask(t.id)}
                  className={`w-full text-left glass-card bar-left ${
                    t.urgent ? 'bar-urgent' : 'bar-task'
                  } pl-3 pr-2.5 py-2 flex items-center gap-2.5 cursor-pointer ${
                    done ? 'opacity-55' : ''
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                    style={{
                      borderColor: done
                        ? 'var(--status-success)'
                        : t.urgent
                          ? 'var(--accent-urgent)'
                          : 'var(--text-muted)',
                      background: done ? 'var(--status-success)' : 'transparent',
                      color: '#fff'
                    }}
                  >
                    {done && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className={`text-[13px] font-semibold truncate ${done ? 'line-through' : ''}`}>
                        {t.title}
                      </span>
                      {t.urgent && (
                        <span
                          className="px-1 py-0.2 rounded text-[10px] font-semibold shrink-0"
                          style={{
                            background: 'var(--accent-urgent-soft)',
                            color: 'var(--accent-urgent-text)'
                          }}
                        >
                          紧急
                        </span>
                      )}
                    </span>
                    <span className="block text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                      {formatTaskTimeLabel(t.kind, t.startTime, t.endTime, state.dayBoundaryHour)}
                      {t.repeatRule !== 'none' ? ` · ${REPEAT_TEXT[t.repeatRule]}` : ''}
                    </span>
                  </span>
                  {t.imagePath && (
                    <img
                      src={`remin-asset://local/${encodeURIComponent(t.imagePath)}`}
                      alt="计划附图"
                      className="w-8 h-8 rounded-[6px] object-cover border shrink-0"
                      style={{ borderColor: 'var(--card-border)' }}
                    />
                  )}
                </button>
              )
            })
          )}
        </div>

        {todayAiring.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold">今日新番</div>
            {todayAiring.map((a) => (
              <div key={a.id} className="glass-card bar-left bar-anime pl-3 pr-2.5 py-2 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                  className="cursor-pointer hover:scale-105 transition-transform shrink-0"
                  data-tip={state.kazumiPath ? '用 Kazumi 观看' : '看番'}
                >
                  <AnimePoster id={a.posterKey} posterUrl={a.posterUrl} width={36} height={48} />
                </button>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold truncate">{a.title}</span>
                    {a.pinned && (
                      <span
                        className="px-1 py-0.2 rounded text-[10px] font-semibold shrink-0"
                        style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                      >
                        置顶
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                    第 {a.currentEp} 集 · {a.watchedEp}/{a.totalEp} ·{' '}
                    {computeSubReadySlot(a.weekday, a.airTime, a.subOffsetMin).displayHint}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void window.reminnote.watchAnimeEp(a.id)}
                  className="px-2 py-1 rounded-[6px] text-xs font-semibold cursor-pointer shrink-0 tabular"
                  style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                >
                  +1
                </button>
              </div>
            ))}
          </div>
        )}

        {activeBacklog.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold">补番进度</div>
            {activeBacklog.map((a) => (
              <div key={a.id} className="glass-card bar-left bar-spark pl-3 pr-2.5 py-2 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void window.reminnote.openKazumi(a.title, a.bgmSubjectId)}
                  className="cursor-pointer hover:scale-105 transition-transform shrink-0"
                  data-tip={state.kazumiPath ? '用 Kazumi 观看' : '看番'}
                >
                  <AnimePoster id={a.posterKey} posterUrl={a.posterUrl} width={36} height={48} />
                </button>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold truncate">{a.title}</span>
                    {a.pinned && (
                      <span
                        className="px-1 py-0.2 rounded text-[10px] font-semibold shrink-0"
                        style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                      >
                        置顶
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                    已完结 · {a.watchedEp}/{a.totalEp}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void window.reminnote.watchAnimeEp(a.id)}
                  className="px-2 py-1 rounded-[6px] text-xs font-semibold cursor-pointer shrink-0 tabular"
                  style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
                >
                  +1
                </button>
              </div>
            ))}
          </div>
        )}

        {state.revisitNote && (
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold">拾光闪念</div>
            <div className="glass-card bar-left bar-spark pl-3 pr-2.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--accent-spark-text)' }}>
                  {formatRelativeSparkTime(state.revisitNote.createdAt)}
                </span>
                <button
                  type="button"
                  onClick={() => void window.reminnote.promoteNoteToTask(state.revisitNote!.id)}
                  className="px-2 py-0.5 rounded-[6px] text-xs font-semibold cursor-pointer shrink-0"
                  style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
                >
                  转计划
                </button>
              </div>
              <div className="text-xs line-clamp-2" style={{ color: 'var(--text-sub)' }}>
                {state.revisitNote.content}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 底部快速唤起快录浮窗 */}
      <button
        type="button"
        onClick={() => void window.reminnote.toggleCapture()}
        className="h-9 px-2.5 rounded-[8px] border flex items-center justify-between text-xs cursor-pointer shrink-0"
        style={{
          background: 'rgba(var(--item-rgb), var(--item-alpha))',
          borderColor: 'var(--glass-border)',
          color: 'var(--text-sub)'
        }}
      >
        <span className="flex items-center gap-1.5 truncate">
          <Plus size={14} strokeWidth={1.75} />
          快速记录（{state.hotkey}）
        </span>
      </button>

      {state.toast && (
        <div
          className={`fixed bottom-14 left-3 right-3 glass-surface px-3 py-1.5 rounded-[10px] text-xs font-semibold flex items-center justify-between gap-2 ${
            state.toast.undoAction ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <span className="truncate">{state.toast.message}</span>
          {state.toast.undoAction && (
            <button
              type="button"
              onClick={() => void window.reminnote.undoToast()}
              className="px-2 py-0.5 rounded-[6px] cursor-pointer font-semibold shrink-0"
              style={{ background: 'var(--accent-task)', color: '#fff' }}
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  )
}
