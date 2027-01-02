import React, { useEffect, useRef, useState } from 'react'
import { AlertCircle, ImagePlus, Trash2, X } from 'lucide-react'
import type { TaskItem, TaskKind, TaskRepeatRule, UpdateTaskInput } from '@shared/types'
import { saveImageFileToLocal } from '../lib/imageUtils'
import { AttachmentThumb } from './AttachmentThumb'
import { MobileDatePickerButton, MobileTimePickerButton } from './MobilePickers'

type Props = {
  task: TaskItem | null
  onClose: () => void
  onSave: (input: UpdateTaskInput) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onPreviewImage: (url: string) => void
}

export function TaskEditSheet({ task, onClose, onSave, onDelete, onPreviewImage }: Props) {
  const [title, setTitle] = useState('')
  const [workDate, setWorkDate] = useState('')
  const [kind, setKind] = useState<TaskKind>('anytime')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:00')
  const [repeatRule, setRepeatRule] = useState<TaskRepeatRule>('none')
  const [urgent, setUrgent] = useState(false)
  const [imagePath, setImagePath] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!task) return
    setTitle(task.title)
    setWorkDate(task.workDate)
    setKind(task.kind)
    setStartTime(task.startTime || '09:00')
    setEndTime(task.endTime || '10:00')
    setRepeatRule(task.repeatRule)
    setUrgent(task.urgent)
    setImagePath(task.imagePath)
  }, [task])

  if (!task) return null

  const handleSave = async () => {
    if (!title.trim()) return
    await onSave({
      id: task.id,
      title: title.trim(),
      workDate,
      kind,
      startTime: kind === 'anytime' ? null : startTime,
      endTime: kind === 'range' ? endTime : null,
      repeatRule,
      urgent,
      imagePath
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="编辑计划"
        className="w-full max-w-lg rounded-t-[24px] p-4 space-y-3 safe-bottom max-h-[88vh] overflow-y-auto"
        style={{ background: 'var(--surface)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">编辑计划</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
          >
            <X size={18} />
          </button>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full px-3 py-2.5 rounded-xl text-[15px]"
          style={{
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border)',
            color: 'var(--text)'
          }}
        />

        <div className="space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--text-sub)' }}>日期</span>
            <MobileDatePickerButton
              value={workDate}
              onChange={setWorkDate}
              displayMode="full"
              className="h-9 px-3 rounded-xl text-sm font-semibold"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--text-sub)' }}>类型</span>
            <div className="flex p-1 rounded-xl gap-0.5" style={{ background: 'var(--surface-subtle)' }}>
              {([
                ['anytime', '全天'],
                ['time', '定时'],
                ['range', '时间段']
              ] as [TaskKind, string][]).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setKind(id)}
                  className="px-3 py-1 rounded-lg text-xs font-semibold btn-press"
                  style={{
                    background: kind === id ? 'var(--surface)' : 'transparent',
                    color: kind === id ? 'var(--accent)' : 'var(--text-sub)'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {kind !== 'anytime' && (
          <div className="grid grid-cols-2 gap-2.5 text-sm">
            <div className="space-y-1">
              <div className="text-xs font-medium" style={{ color: 'var(--text-sub)' }}>开始时间</div>
              <MobileTimePickerButton
                value={startTime}
                onChange={setStartTime}
                title="开始时间"
                className="w-full h-10 px-3 rounded-xl text-sm text-left"
              />
            </div>
            {kind === 'range' && (
              <div className="space-y-1">
                <div className="text-xs font-medium" style={{ color: 'var(--text-sub)' }}>结束时间</div>
                <MobileTimePickerButton
                  value={endTime}
                  onChange={setEndTime}
                  title="结束时间"
                  className="w-full h-10 px-3 rounded-xl text-sm text-left"
                />
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {([
            ['none', '不重复'],
            ['daily', '每天'],
            ['weekday', '工作日'],
            ['weekly', '每周']
          ] as [TaskRepeatRule, string][]).map(([rule, label]) => (
            <button
              key={rule}
              type="button"
              onClick={() => setRepeatRule(rule)}
              className="px-3 py-1.5 rounded-xl font-semibold"
              style={{
                background: repeatRule === rule ? 'var(--accent)' : 'var(--surface-subtle)',
                color: repeatRule === rule ? 'var(--on-accent)' : 'var(--text-sub)'
              }}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setUrgent((v) => !v)}
            className="px-3 py-1.5 rounded-xl font-semibold flex items-center gap-1"
            style={{
              background: urgent ? 'var(--urgent-soft)' : 'var(--surface-subtle)',
              color: urgent ? 'var(--urgent)' : 'var(--text-sub)'
            }}
          >
            <AlertCircle size={13} />
            紧急
          </button>
        </div>

        <div className="flex items-center gap-2">
          {imagePath && (
            <AttachmentThumb fileName={imagePath} className="w-12 h-12" onPreview={onPreviewImage} />
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5"
            style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
          >
            <ImagePlus size={14} />
            {imagePath ? '更换图片' : '添加图片'}
          </button>
          {imagePath && (
            <button
              type="button"
              onClick={() => setImagePath(null)}
              className="h-9 px-3 rounded-xl text-xs font-medium"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
            >
              移除
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              setImagePath(await saveImageFileToLocal(f))
            }}
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={async () => {
              await onDelete(task.id)
              onClose()
            }}
            className="h-10 px-3.5 rounded-xl text-sm font-semibold flex items-center gap-1"
            style={{ background: 'var(--urgent-soft)', color: 'var(--urgent)' }}
          >
            <Trash2 size={15} />
            删除
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="h-10 px-6 rounded-xl text-sm font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
