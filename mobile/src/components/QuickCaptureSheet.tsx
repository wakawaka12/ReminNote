import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Calendar,
  Camera,
  ImagePlus,
  Repeat,
  Sparkles,
  X
} from 'lucide-react'
import { parseCaptureInput } from '@shared/nlp'
import { saveBase64ImageToLocal, saveImageFileToLocal } from '../lib/imageUtils'
import type { PendingSharePayload } from '../lib/nativeBridge'
import { AttachmentThumb } from './AttachmentThumb'

export type CaptureSubmitPayload = {
  mode: 'task' | 'spark'
  rawText: string
  urgent: boolean
  imagePath: string | null
  baseWorkDate: string
}

type Props = {
  open: boolean
  defaultMode: 'task' | 'spark'
  baseWorkDate: string
  dayBoundaryHour: number
  pendingShare?: PendingSharePayload | null
  onClose: () => void
  onSubmit: (payload: CaptureSubmitPayload) => Promise<void>
  onPreviewImage: (url: string) => void
}

const REPEAT_LABELS: Record<string, string> = {
  daily: '每天',
  weekday: '工作日',
  weekly: '每周'
}

export function QuickCaptureSheet({
  open,
  defaultMode,
  baseWorkDate,
  dayBoundaryHour,
  pendingShare,
  onClose,
  onSubmit,
  onPreviewImage
}: Props) {
  const [mode, setMode] = useState<'task' | 'spark'>(defaultMode)
  const [text, setText] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [imagePath, setImagePath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!open) return
    setMode(pendingShare ? 'spark' : defaultMode)
    setUrgent(false)
    if (pendingShare) {
      const combined = [pendingShare.subject, pendingShare.text].filter(Boolean).join('\n').trim()
      setText(combined)
      if (pendingShare.imageBase64) {
        void saveBase64ImageToLocal(pendingShare.imageBase64, pendingShare.imageMime || 'image/jpeg')
          .then((name) => setImagePath(name))
          .catch(() => setImagePath(null))
      } else {
        setImagePath(null)
      }
    } else {
      setText('')
      setImagePath(null)
    }
    setTimeout(() => textAreaRef.current?.focus(), 120)
  }, [open, defaultMode, pendingShare])

  const parsed = useMemo(() => {
    if (mode !== 'task' || !text.trim()) return null
    return parseCaptureInput(text, new Date(), dayBoundaryHour, baseWorkDate)
  }, [mode, text, dayBoundaryHour, baseWorkDate])

  if (!open) return null

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const savedName = await saveImageFileToLocal(file)
    setImagePath(savedName)
  }

  const handleSubmit = async () => {
    if ((!text.trim() && !imagePath) || busy) return
    setBusy(true)
    try {
      await onSubmit({
        mode,
        rawText: text.trim() || (imagePath ? '[图片]' : ''),
        urgent: mode === 'task' ? urgent : false,
        imagePath,
        baseWorkDate
      })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="快速记录"
        className="w-full max-w-lg rounded-t-[24px] p-4 space-y-3 safe-bottom"
        style={{ background: 'var(--surface)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex p-1 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
            <button
              type="button"
              onClick={() => setMode('task')}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold btn-press"
              style={{
                background: mode === 'task' ? 'var(--surface)' : 'transparent',
                color: mode === 'task' ? 'var(--accent)' : 'var(--text-sub)'
              }}
            >
              <Calendar size={15} />
              日程
            </button>
            <button
              type="button"
              onClick={() => setMode('spark')}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold btn-press"
              style={{
                background: mode === 'spark' ? 'var(--surface)' : 'transparent',
                color: mode === 'spark' ? 'var(--spark)' : 'var(--text-sub)'
              }}
            >
              <Sparkles size={15} />
              灵感
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
          >
            <X size={18} />
          </button>
        </div>

        <textarea
          ref={textAreaRef}
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            mode === 'task'
              ? '例：明天 12:30 吃维生素'
              : '记录想法或链接…'
          }
          className="w-full rounded-2xl p-3 text-[15px] leading-relaxed resize-none"
          style={{
            background: 'var(--surface-subtle)',
            color: 'var(--text)',
            border: '1px solid var(--border)'
          }}
        />

        {mode === 'task' && parsed && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(urgent || parsed.urgent) && (
              <span
                className="px-2 py-0.5 rounded-full font-semibold"
                style={{ background: 'var(--urgent-soft)', color: 'var(--urgent)' }}
              >
                紧急
              </span>
            )}
            <span
              className="px-2 py-0.5 rounded-full font-semibold tabular"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {parsed.workDate}
              {parsed.kind === 'time' && parsed.startTime ? ` ${parsed.startTime}` : ''}
              {parsed.kind === 'range' && parsed.startTime && parsed.endTime
                ? ` ${parsed.startTime}–${parsed.endTime}`
                : ''}
              {parsed.kind === 'anytime' ? ' 全天' : ''}
            </span>
            {parsed.repeatRule !== 'none' && (
              <span
                className="px-2 py-0.5 rounded-full font-semibold flex items-center gap-1"
                style={{ background: 'var(--anime-soft)', color: 'var(--anime)' }}
              >
                <Repeat size={11} />
                {REPEAT_LABELS[parsed.repeatRule] || parsed.repeatRule}
              </span>
            )}
            <span className="truncate max-w-[180px]" style={{ color: 'var(--text-sub)' }}>
              {parsed.title}
            </span>
          </div>
        )}

        {imagePath && (
          <div className="flex items-center gap-2">
            <AttachmentThumb fileName={imagePath} className="w-16 h-16" onPreview={onPreviewImage} />
            <button
              type="button"
              onClick={() => setImagePath(null)}
              className="text-xs px-2.5 py-1 rounded-lg font-medium"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
            >
              移除图片
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold btn-press"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
            >
              <ImagePlus size={16} />
              相册
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="h-10 px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold btn-press"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
            >
              <Camera size={16} />
              拍照
            </button>
            {mode === 'task' && (
              <button
                type="button"
                onClick={() => setUrgent((v) => !v)}
                className="h-10 px-3 rounded-xl flex items-center gap-1 text-xs font-semibold btn-press"
                style={{
                  background: urgent ? 'var(--urgent-soft)' : 'var(--surface-subtle)',
                  color: urgent ? 'var(--urgent)' : 'var(--text-sub)'
                }}
              >
                <AlertCircle size={15} />
                紧急
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={busy || (!text.trim() && !imagePath)}
            onClick={() => void handleSubmit()}
            className="h-10 px-5 rounded-xl text-sm font-semibold disabled:opacity-40 btn-press"
            style={{
              background: mode === 'task' ? 'var(--accent)' : 'var(--spark)',
              color: mode === 'task' ? 'var(--on-accent)' : 'var(--on-spark)'
            }}
          >
            {busy ? '保存中' : mode === 'task' ? '添加计划' : '存灵感'}
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleFilePick(e)}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => void handleFilePick(e)}
        />
      </div>
    </div>
  )
}
