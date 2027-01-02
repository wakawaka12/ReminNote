import { useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, ImagePlus, X } from 'lucide-react'
import { parseCaptureInput } from '@shared/nlp'
import type { AppState } from '@shared/types'

export function CaptureView({ state }: { state: AppState }): React.JSX.Element {
  const [text, setText] = useState(state.captureDraft)
  const [forceMode, setForceMode] = useState<'task' | 'spark' | null>(null)
  const [forceUrgent, setForceUrgent] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const lastSentDraftRef = useRef(state.captureDraft)

  useEffect(() => {
    // 仅在外部草稿变化且非输入法组合态时同步，避免打断中文拼音输入
    if (!composingRef.current && state.captureDraft !== lastSentDraftRef.current) {
      lastSentDraftRef.current = state.captureDraft
      setText(state.captureDraft)
    }
  }, [state.captureDraft])

  useEffect(() => {
    inputRef.current?.focus()
    return window.reminnote.onCaptureFocus(() => {
      inputRef.current?.focus()
    })
  }, [])

  const parsed = useMemo(
    () => parseCaptureInput(text, new Date(), state.dayBoundaryHour),
    [text, state.dayBoundaryHour]
  )

  const hasImage = Boolean(state.captureDraftImage)
  const mode: 'task' | 'spark' =
    forceMode ?? (hasImage && !text.trim() ? 'spark' : parsed.suggestedMode)
  const isTask = mode === 'task'
  const isUrgent = isTask && (forceUrgent || parsed.urgent)

  const submit = (): void => {
    if (!text.trim() && !state.captureDraftImage) return
    lastSentDraftRef.current = ''
    void window.reminnote.submitCapture({
      text,
      mode,
      imageFileName: state.captureDraftImage?.fileName ?? null,
      urgent: isUrgent
    })
    setText('')
    setForceMode(null)
    setForceUrgent(false)
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    const items = Array.from(e.clipboardData.items)
    if (items.some((item) => item.type.startsWith('image/'))) {
      e.preventDefault()
      void window.reminnote.pasteCaptureImage()
    }
  }

  return (
    <div
      className={`w-full h-full p-4 pl-5 flex flex-col justify-between gap-2.5 overflow-hidden select-none bar-left ${
        isUrgent ? 'bar-urgent' : isTask ? 'bar-task' : 'bar-spark'
      } ${state.material === 'none' ? 'glass-surface rounded-[14px]' : 'native-bubble-glass'}`}
    >
      <div className="space-y-2.5 min-w-0">
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={text}
            placeholder="输入计划或闪念…"
            onPaste={handlePaste}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false
              const val = e.currentTarget.value
              lastSentDraftRef.current = val
              setText(val)
              void window.reminnote.setCaptureDraft(val)
            }}
            onChange={(e) => {
              const val = e.target.value
              setText(val)
              if (!composingRef.current) {
                lastSentDraftRef.current = val
                void window.reminnote.setCaptureDraft(val)
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Tab') {
                e.preventDefault()
                setForceMode(isTask ? 'spark' : 'task')
              } else if (e.key === 'Enter') {
                submit()
              } else if (e.key === 'Escape') {
                lastSentDraftRef.current = text
                void window.reminnote.hideCapture(text)
              }
            }}
            className="flex-1 bg-transparent outline-none text-[15px] font-semibold"
            style={{ color: 'var(--text-main)' }}
          />
          <button
            type="button"
            onClick={() => void window.reminnote.pasteCaptureImage()}
            className="ctrl-btn w-7 h-7 flex items-center justify-center shrink-0"
            data-tip="从剪贴板粘贴图片"
            aria-label="从剪贴板粘贴图片"
          >
            <ImagePlus size={14} strokeWidth={1.75} />
          </button>
          {isTask && (
            <button
              type="button"
              onClick={() => setForceUrgent((prev) => !prev)}
              className="px-2 py-1 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              style={{
                background: isUrgent ? 'var(--accent-urgent-soft)' : 'var(--ctrl-bg)',
                color: isUrgent ? 'var(--accent-urgent-text)' : 'var(--text-muted)'
              }}
              data-tip="紧急提醒：穿透免打扰、全屏与静音"
            >
              <BellRing size={11} strokeWidth={2} />
              紧急
            </button>
          )}
          <button
            type="button"
            onClick={() => setForceMode(isTask ? 'spark' : 'task')}
            className="px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer shrink-0"
            style={{
              background: isTask ? 'var(--accent-task-soft)' : 'var(--accent-spark-soft)',
              color: isTask ? 'var(--accent-task-text)' : 'var(--accent-spark-text)'
            }}
          >
            {isTask ? '计划' : '闪念'}
          </button>
        </div>

        {/* 实时自然语言解析预览 */}
        {(text.trim() || hasImage) && (
          <div className="flex flex-wrap items-center gap-2 text-xs tabular">
            {isUrgent && (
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
              style={{
                background: isTask ? 'var(--accent-task-soft)' : 'var(--accent-spark-soft)',
                color: isTask ? 'var(--accent-task-text)' : 'var(--accent-spark-text)'
              }}
            >
              {isTask ? `${parsed.workDate.slice(5)} · ${parsed.previewLabel}` : '拾光闪念'}
            </span>
            {isTask && parsed.title !== text.trim() && (
              <span className="truncate max-w-[300px]" style={{ color: 'var(--text-sub)' }}>
                标题：{parsed.title}
              </span>
            )}
            {parsed.url && (
              <span className="truncate max-w-[180px]" style={{ color: 'var(--text-muted)' }}>
                含链接
              </span>
            )}
            {hasImage && (
              <span
                className="px-2 py-0.5 rounded-full font-semibold"
                style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
              >
                含附图
              </span>
            )}
          </div>
        )}

        {/* 已粘贴图片缩略图草稿 */}
        {state.captureDraftImage && (
          <div className="flex items-center gap-2.5 pt-0.5">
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

      <div
        className="flex items-center justify-between text-xs pt-2 border-t shrink-0"
        style={{ borderColor: 'var(--card-border)', color: 'var(--text-sub)' }}
      >
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Enter 保存 · Tab 切换
        </div>
        <button
          type="button"
          onClick={submit}
          className="px-3 py-1 rounded-[8px] font-semibold text-white cursor-pointer"
          style={{
            background: isUrgent
              ? 'var(--accent-urgent)'
              : isTask
                ? 'var(--accent-task)'
                : 'var(--accent-spark)'
          }}
        >
          保存
        </button>
      </div>
    </div>
  )
}
