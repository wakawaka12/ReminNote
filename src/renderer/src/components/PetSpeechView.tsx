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

  return (
    <div
      className={`w-full h-full p-2.5 flex flex-col justify-between gap-2 overflow-hidden select-none ${
        state.material === 'none' ? 'glass-surface rounded-[14px]' : 'native-bubble-glass'
      }`}
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-[6px] h-[6px] rounded-full shrink-0"
            style={{ background: accentColor, boxShadow: `0 0 8px ${accentColor}` }}
          />
          <span className="text-[11px] font-semibold truncate" style={{ color: accentText }}>
            {isUrgent ? `${speech.speaker} · 紧急` : speech.speaker}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void window.reminnote.petDismissSpeech(false)}
          className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:opacity-80 shrink-0"
          style={{ background: 'var(--ctrl-bg)', color: 'var(--text-muted)' }}
          data-tip="关闭气泡（不静默今日）"
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      </div>

      <div
        className="flex-1 text-[12px] leading-[1.45] line-clamp-2 flex items-center min-h-0"
        style={{ color: 'var(--text-main)' }}
      >
        {speech.text}
      </div>

      {speech.actionLabel && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void window.reminnote.petSpeechAction()}
            className="flex-1 py-1.5 rounded-[8px] text-[12px] font-semibold text-white cursor-pointer"
            style={{ background: accentColor }}
          >
            {speech.actionLabel}
          </button>
          {speech.kind === 'alert' &&
            speech.alertId &&
            speech.alertKind !== 'quota' &&
            speech.dismissLabel !== '今日静默' &&
            speech.actionLabel !== '查看计划' &&
            speech.actionLabel !== '打开日程' && (
              <button
                type="button"
                onClick={() => void window.reminnote.resolveAlert(speech.alertId!, 'snooze', 15)}
                className="ctrl-btn px-2 py-1.5 text-[12px] font-semibold tabular"
                data-tip="稍后 15 分钟再提醒"
              >
                15m
              </button>
            )}
          <button
            type="button"
            onClick={() =>
              void window.reminnote.petDismissSpeech(speech.dismissLabel === '今日静默')
            }
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-semibold"
          >
            {speech.dismissLabel ?? '知道了'}
          </button>
        </div>
      )}
    </div>
  )
}
