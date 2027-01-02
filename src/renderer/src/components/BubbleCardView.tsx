import { Check, Plus, RefreshCw } from 'lucide-react'
import { formatQuotaCountdown, formatQuotaResetLocal } from '@shared/agyQuota'
import { computeSubReadySlot, selectBubbleHighlightAnime } from '@shared/anime'
import {
  compareTasksByLogicalTime,
  formatTaskTimeLabel,
  formatWorkDateLabel
} from '@shared/date'
import type { AppState } from '@shared/types'
import { AnimePoster } from './posters'

export function BubbleCardView({ state }: { state: AppState }): React.JSX.Element {
  const cur = state.alerts[0]
  const isAnime = cur?.kind === 'anime'
  const isQuota = cur?.kind === 'quota'
  const isUrgent = Boolean(cur?.urgent)

  const openTodayTasks = state.todayTasks
    .filter((t) => t.status === 'open')
    .sort((a, b) => compareTasksByLogicalTime(a, b, state.dayBoundaryHour))
  const nextTask = openTodayTasks[0] ?? state.overdueTasks[0]
  const firstAnime = selectBubbleHighlightAnime(
    state.anime,
    state.todayWorkDate,
    state.dayBoundaryHour
  )

  const statusText = cur
    ? isUrgent
      ? '紧急提醒'
      : cur.allDayScope === 'eve'
        ? '明日全天计划预告'
        : cur.allDayScope === 'single' || cur.allDayScope === 'summary'
          ? '全天计划提醒'
          : cur.isSummary
            ? '补弹汇总'
            : isQuota
              ? '反重力额度提醒'
              : isAnime
                ? '新番更新提醒'
                : '计划到点提醒'
    : state.inQuietHours
      ? `免打扰中 · ${state.quietStart}–${state.quietEnd}`
      : openTodayTasks.length > 0
        ? `今日待办 ${openTodayTasks.length} 项`
        : state.overdueTasks.length > 0
          ? `昨日遗留 ${state.overdueTasks.length} 项`
          : '此刻安静'

  const metaBadge = cur
    ? state.alerts.length > 1
      ? `还有 ${state.alerts.length - 1} 条`
      : isUrgent
        ? '紧急'
        : isQuota
          ? '额度提醒'
          : isAnime
            ? '追番提醒'
            : '日程提醒'
    : `${formatWorkDateLabel(state.todayWorkDate).split(' ')[0]} · ${String(state.dayBoundaryHour).padStart(2, '0')}:00`

  const accentColor = isUrgent
    ? 'var(--accent-urgent)'
    : isQuota
      ? 'var(--accent-spark)'
      : isAnime
        ? 'var(--accent-anime)'
        : 'var(--accent-task)'
  const accentText = isUrgent
    ? 'var(--accent-urgent-text)'
    : isQuota
      ? 'var(--accent-spark-text)'
      : isAnime
        ? 'var(--accent-anime-text)'
        : 'var(--accent-task-text)'

  return (
    <div
      className={`w-full h-full p-3 flex flex-col justify-between gap-2 overflow-hidden select-none ${
        state.material === 'none' ? 'glass-surface rounded-[14px]' : 'native-bubble-glass'
      }`}
      style={{
        boxShadow: isUrgent
          ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-urgent) 42%, transparent)'
          : undefined
      }}
      onMouseEnter={() => window.reminnote.setBubbleHover('card', true)}
      onMouseLeave={() => window.reminnote.setBubbleHover('card', false)}
    >
      {/* 顶栏状态点 + 日期/计数徽章 */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-[7px] h-[7px] rounded-full shrink-0"
            style={{ background: accentColor, boxShadow: `0 0 8px ${accentColor}` }}
          />
          <span className="text-xs font-semibold truncate" style={{ color: accentText }}>
            {statusText}
          </span>
        </div>
        <span
          className="px-1.5 py-0.5 rounded-full text-[11px] tabular shrink-0"
          style={{ background: 'var(--ctrl-bg)', color: 'var(--text-muted)' }}
        >
          {metaBadge}
        </span>
      </div>

      {/* 主体内容区 */}
      {cur ? (
        <div className="flex-1 flex flex-col justify-center gap-2 min-h-0">
          <div className="glass-card p-2.5 flex items-center gap-2.5 min-w-0">
            {isAnime && (cur.posterUrl || cur.poster) && (
              <AnimePoster
                id={cur.poster ?? 'frieren'}
                posterUrl={cur.posterUrl}
                width={38}
                height={50}
              />
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[13px] font-semibold truncate">{cur.title}</div>
              <div className="text-xs tabular line-clamp-2" style={{ color: 'var(--text-sub)' }}>
                {cur.sub}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void window.reminnote.resolveAlert(cur.id, 'primary')}
              className="flex-1 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer border"
              style={{
                background: isUrgent
                  ? 'var(--accent-urgent-soft)'
                  : isQuota
                    ? 'var(--accent-spark-soft)'
                    : isAnime
                      ? 'var(--accent-anime-soft)'
                      : 'var(--accent-task-soft)',
                color: accentText,
                borderColor: accentColor
              }}
            >
              {cur.allDayScope === 'eve'
                ? '查看计划'
                : cur.isSummary
                  ? '打开日程'
                  : isQuota
                    ? '查看额度'
                    : isAnime
                      ? state.kazumiPath
                        ? '用 Kazumi 观看'
                        : '看番'
                      : '标记完成'}
            </button>
            {cur.allDayScope === 'single' ? (
              <>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'mute-today')}
                  className="ctrl-btn px-2.5 py-1.5 text-xs font-semibold"
                  data-tip="今天不再提醒，明天换日后再兜底"
                >
                  今日静默
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'dismiss')}
                  className="ctrl-btn px-2 py-1.5 text-xs font-semibold tabular"
                  data-tip="稍后按设定间隔再提醒"
                >
                  {state.allDayReminderIntervalHours || 3}h后
                </button>
              </>
            ) : cur.allDayScope === 'summary' ? (
              <>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'mute-today')}
                  className="ctrl-btn px-2.5 py-1.5 text-xs font-semibold"
                  data-tip="今天不再汇总提醒，明天换日后再兜底"
                >
                  今日静默
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'dismiss')}
                  className="ctrl-btn px-2.5 py-1.5 text-xs font-semibold"
                >
                  稍后
                </button>
              </>
            ) : cur.isSummary || isQuota ? (
              <button
                type="button"
                onClick={() => void window.reminnote.resolveAlert(cur.id, 'dismiss')}
                className="ctrl-btn px-3 py-1.5 text-xs font-semibold"
              >
                知道了
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'snooze', 15)}
                  className="ctrl-btn px-2.5 py-1.5 text-xs font-semibold tabular"
                  data-tip="推迟 15 分钟"
                >
                  15m
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.resolveAlert(cur.id, 'snooze', 60)}
                  className="ctrl-btn px-2.5 py-1.5 text-xs font-semibold tabular"
                  data-tip="推迟 1 小时"
                >
                  1h
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-center gap-1.5 min-h-0">
          <div className="glass-card px-2.5 py-1.5 flex items-center gap-2 min-w-0">
            {nextTask ? (
              <button
                type="button"
                onClick={() => void window.reminnote.toggleTask(nextTask.id)}
                className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0 cursor-pointer hover:opacity-80"
                style={{ borderColor: 'var(--accent-task)', color: 'var(--accent-task)' }}
                data-tip="点击标记完成"
              >
                <Check size={10} strokeWidth={2.5} className="opacity-40 hover:opacity-100" />
              </button>
            ) : (
              <span
                className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 text-white"
                style={{ background: 'var(--status-success)' }}
              >
                <Check size={10} strokeWidth={3} />
              </span>
            )}
            <span className="flex-1 min-w-0 text-[12px] font-semibold truncate">
              {nextTask ? nextTask.title : '今日已完成'}
            </span>
            {nextTask && (
              <span
                className="px-1.5 py-0.5 rounded-[5px] text-[11px] tabular shrink-0"
                style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
              >
                {nextTask.workDate !== state.todayWorkDate
                  ? '遗留'
                  : formatTaskTimeLabel(
                      nextTask.kind,
                      nextTask.startTime,
                      nextTask.endTime,
                      state.dayBoundaryHour
                    ).split(' ')[0]}
              </span>
            )}
          </div>

          {firstAnime && (
            <div className="glass-card px-2.5 py-1.5 flex items-center gap-2.5 min-w-0">
              <AnimePoster
                id={firstAnime.posterKey}
                posterUrl={firstAnime.posterUrl}
                width={26}
                height={36}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{firstAnime.title}</div>
                <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                  {firstAnime.mode === 'airing'
                    ? `${computeSubReadySlot(firstAnime.weekday, firstAnime.airTime, firstAnime.subOffsetMin).displayHint} · ${firstAnime.watchedEp}/${firstAnime.totalEp}`
                    : `补番 ${firstAnime.watchedEp}/${firstAnime.totalEp}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void window.reminnote.openKazumi(firstAnime.title, firstAnime.bgmSubjectId)}
                className="px-2 py-1 rounded-[6px] text-[11px] font-semibold shrink-0 cursor-pointer"
                style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
              >
                看番
              </button>
            </div>
          )}

          {state.agyQuota.enabled && (() => {
            const agy = state.agyQuota
            const grouped = new Map<string, typeof agy.buckets>()
            for (const b of agy.buckets) {
              const list = grouped.get(b.groupShort) ?? []
              list.push(b)
              grouped.set(b.groupShort, list)
            }
            const pctColor = (pct: number): string =>
              pct <= agy.lowThresholdPct
                ? 'var(--accent-urgent)'
                : pct <= 40
                  ? '#F59E0B'
                  : 'var(--status-success)'
            const tipLines = [
              agy.antigravityRunning
                ? 'Antigravity 运行中（每 5 分钟自动检测）'
                : 'Antigravity 待机（已暂停自动轮询）',
              ...agy.buckets.map((b) => {
                const localReset = formatQuotaResetLocal(b.resetTime)
                return b.resetTime
                  ? `${b.groupShort} ${b.windowLabel}：剩 ${b.remainingPct}% · ${formatQuotaCountdown(b.resetTime)}${localReset ? ` (${localReset})` : ''}`
                  : `${b.groupShort} ${b.windowLabel}：满额 100%`
              })
            ]
            return (
              <div className="glass-card px-2.5 py-1.5 flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => void window.reminnote.openMainWindow('settings')}
                  className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer hover:opacity-85"
                  data-tip={tipLines.join('\n')}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      background: agy.antigravityRunning ? 'var(--status-success)' : 'var(--text-muted)'
                    }}
                  />
                  <span
                    className="text-[11px] font-semibold shrink-0"
                    style={{ color: 'var(--accent-spark-text)' }}
                  >
                    反重力
                  </span>
                  {grouped.size === 0 ? (
                    <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {agy.loading ? '查询中...' : agy.lastError || '点击刷新额度'}
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 min-w-0 overflow-hidden text-[11px] tabular">
                      {Array.from(grouped.entries()).map(([groupName, items]) => {
                        const shortName =
                          groupName === 'Claude / GPT' ? 'C/G' : groupName
                        const minPct = Math.min(...items.map((i) => i.remainingPct))
                        const pcts = items.map((i) => `${i.remainingPct}%`)
                        const text =
                          items.length > 1 && new Set(pcts).size === 1
                            ? pcts[0]
                            : pcts.join('/')
                        return (
                          <span key={groupName} className="truncate whitespace-nowrap">
                            <span style={{ color: 'var(--text-muted)' }}>{shortName} </span>
                            <span className="font-semibold" style={{ color: pctColor(minPct) }}>
                              {text}
                            </span>
                          </span>
                        )
                      })}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void window.reminnote.refreshAgyQuota()}
                  disabled={agy.loading}
                  className="ctrl-btn w-5 h-5 flex items-center justify-center shrink-0 disabled:opacity-60"
                  data-tip="手动刷新反重力额度"
                  aria-label="手动刷新反重力额度"
                >
                  <RefreshCw size={11} strokeWidth={2} className={agy.loading ? 'animate-spin' : ''} />
                </button>
              </div>
            )
          })()}
        </div>
      )}

      {/* 底部双操作栏 */}
      <div
        className="flex items-center gap-2 pt-1.5 border-t shrink-0"
        style={{ borderColor: 'var(--card-border)' }}
      >
        <button
          type="button"
          onClick={() => void window.reminnote.toggleCapture()}
          className="ctrl-btn flex-1 py-1.5 text-xs font-semibold flex items-center justify-center gap-1"
        >
          <Plus size={12} strokeWidth={2} />
          快速记录
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.setSideOpen(true)}
          className="flex-1 py-1.5 rounded-[8px] text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
          style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
        >
          展开侧边小窗 →
        </button>
      </div>
    </div>
  )
}
