import { X } from 'lucide-react'
import type { AppState } from '@shared/types'

export function PetSpeechView({ state }: { state: AppState }): React.JSX.Element {
  const speech = state.petSpeech
  if (!speech) {
    return <div className="w-full h-full bg-transparent" />
  }

  const isAnimeAlert = speech.kind === 'alert' && speech.alertKind === 'anime'
  const isQuotaAlert = speech.kind === 'alert' && speech.alertKind === 'quota'
  const isUrgent = Boolean(speech.urgent)
  const accentColor = isUrgent
    ? 'var(--accent-urgent)'
    : isQuotaAlert
      ? 'var(--accent-spark)'
      : isAnimeAlert
        ? 'var(--accent-anime)'
        : 'var(--accent-task)'
  const accentText = isUrgent
    ? 'var(--accent-urgent-text)'
    : isQuotaAlert
      ? 'var(--accent-spark-text)'
      : isAnimeAlert
        ? 'var(--accent-anime-text)'
        : 'var(--accent-task-text)'

  const alertBadge =
    speech.kind !== 'alert'
      ? null
      : isUrgent
        ? '紧急'
        : isQuotaAlert
          ? '额度'
          : isAnimeAlert
            ? '新番'
            : '到点'

  const remainingCount =
    speech.kind === 'alert'
      ? state.alerts.filter((a) => a.id !== speech.alertId).length
      : 0

  const accentSoft = isUrgent
    ? 'var(--accent-urgent-soft)'
    : isQuotaAlert
      ? 'var(--accent-spark-soft)'
      : isAnimeAlert
        ? 'var(--accent-anime-soft)'
        : 'var(--accent-task-soft)'

  return (
    <div
      className={`w-full h-full p-2.5 flex flex-col justify-between overflow-hidden select-none ${
        speech.title ? 'gap-1.5' : 'gap-2'
      } ${state.material === 'none' ? 'glass-surface rounded-[14px]' : 'native-bubble-glass'}`}
      style={{
        boxShadow: isUrgent
          ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-urgent) 42%, transparent)'
          : undefined
      }}
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-[6px] h-[6px] rounded-full shrink-0"
            style={{ background: accentColor, boxShadow: `0 0 8px ${accentColor}` }}
          />
          <span className="text-[11px] font-semibold truncate" style={{ color: accentText }}>
            {alertBadge ? `${speech.speaker} · ${alertBadge}` : speech.speaker}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {remainingCount > 0 && (
            <span
              className="px-1.5 py-[1px] rounded-full text-[10px] font-semibold tabular shrink-0 whitespace-nowrap"
              style={{ background: 'var(--ctrl-bg)', color: accentText }}
            >
              还有 {remainingCount} 条
            </span>
          )}
          <button
            type="button"
            onClick={() => void window.reminnote.petDismissSpeech(false, true)}
            className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:opacity-80 shrink-0"
            style={{ background: 'var(--ctrl-bg)', color: 'var(--text-muted)' }}
            data-tip="收起气泡（保留未读角标）"
            aria-label="收起气泡"
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        </div>
      </div>

      {speech.title ? (
        <div className="flex-1 flex flex-col justify-center gap-0.5 min-h-0">
          <div
            className="text-[13px] font-semibold leading-[1.35] line-clamp-2 break-words"
            style={{ color: 'var(--text-main)' }}
            title={speech.title}
          >
            {speech.title}
          </div>
          {(speech.sub || speech.text) && (
            <div
              className="text-[11px] leading-[1.35] truncate tabular"
              style={{ color: 'var(--text-sub)' }}
              title={speech.sub || speech.text}
            >
              {speech.sub || speech.text}
            </div>
          )}
        </div>
      ) : (
        <div
          className="flex-1 text-[12px] leading-[1.45] line-clamp-2 flex items-center min-h-0"
          style={{ color: 'var(--text-main)' }}
        >
          {speech.text}
        </div>
      )}

      {speech.actionLabel && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void window.reminnote.petSpeechAction()}
            className="flex-1 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer border whitespace-nowrap shrink-0"
            style={{
              background: accentSoft,
              color: accentText,
              borderColor: accentColor
            }}
          >
            {speech.actionLabel}
          </button>
          {speech.kind === 'alert' &&
            Boolean(speech.alertId) &&
            speech.alertKind !== 'quota' &&
            !speech.isSummary &&
            !speech.allDayScope && (
              <button
                type="button"
                onClick={() => void window.reminnote.resolveAlert(speech.alertId!, 'snooze', 15)}
                className="ctrl-btn px-2 py-1.5 text-[12px] font-semibold tabular whitespace-nowrap shrink-0"
                data-tip="稍后 15 分钟再提醒"
              >
                15m
              </button>
            )}
          <button
            type="button"
            onClick={() =>
              void window.reminnote.petDismissSpeech(
                speech.allDayScope === 'single' || speech.allDayScope === 'summary'
              )
            }
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0"
          >
            {speech.dismissLabel ?? '知道了'}
          </button>
        </div>
      )}
    </div>
  )
}
