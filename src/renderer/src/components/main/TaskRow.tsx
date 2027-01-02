import { useState } from 'react'
import { BellRing, Check, ImagePlus, Pencil, Trash2, X } from 'lucide-react'
import { formatShortWorkDate, formatTaskTimeLabel } from '@shared/date'
import type { TaskItem, TaskKind, TaskRepeatRule } from '@shared/types'
import { GlassTimePicker } from '../GlassControls'
import { REPEAT_TEXT, getAssetUrl } from './constants'

export function TaskRow({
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
            className="flex-1 px-2.5 py-1.5 rounded-[7px] border bg-transparent text-[13px]"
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
            className="h-7 px-2 rounded-[7px] border text-xs tabular"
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
