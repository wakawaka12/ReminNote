import React, { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { Archive, CalendarPlus, ExternalLink, Sparkles, Trash2 } from 'lucide-react'
import type { NoteItem } from '@shared/types'
import { AttachmentThumb } from './AttachmentThumb'

type Props = {
  notes: NoteItem[]
  onPromoteToTask: (note: NoteItem) => Promise<void>
  onArchiveNote: (id: string) => Promise<void>
  onRestoreNote: (id: string) => Promise<void>
  onDismissNote: (id: string) => Promise<void>
  onOpenUrl: (url: string) => Promise<void>
  onPreviewImage: (url: string) => void
}

export function SparksTab({
  notes,
  onPromoteToTask,
  onArchiveNote,
  onRestoreNote,
  onDismissNote,
  onOpenUrl,
  onPreviewImage
}: Props) {
  const [showArchived, setShowArchived] = useState(false)

  const activeNotes = useMemo(
    () => notes.filter((n) => n.status === 'active').sort((a, b) => b.createdAt - a.createdAt),
    [notes]
  )
  const archivedNotes = useMemo(
    () => notes.filter((n) => n.status === 'archived').sort((a, b) => b.updatedAt - a.updatedAt),
    [notes]
  )

  const revisitNote = useMemo(() => {
    const dayAgo = Date.now() - 24 * 3_600_000
    return activeNotes.find((n) => n.createdAt <= dayAgo) ?? null
  }, [activeNotes])

  const visibleActiveNotes = useMemo(
    () => (revisitNote ? activeNotes.filter((n) => n.id !== revisitNote.id) : activeNotes),
    [activeNotes, revisitNote]
  )

  return (
    <div className="px-4 pt-3 pb-24 space-y-3.5 max-w-lg mx-auto">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">灵感箱</h1>
        <div className="text-xs mt-0.5 tabular" style={{ color: 'var(--text-sub)' }}>
          待整理 {activeNotes.length} · 已归档 {archivedNotes.length}
        </div>
      </div>

      {revisitNote && (
        <div
          className="card p-3.5 space-y-2"
          style={{ borderLeft: '3.5px solid var(--spark)' }}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--spark)' }}>
            <Sparkles size={13} />
            旧灵感回顾 · {dayjs(revisitNote.createdAt).format('MM-DD')}
          </div>
          <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
            {revisitNote.content}
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void onPromoteToTask(revisitNote)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
            >
              转为日程
            </button>
            <button
              type="button"
              onClick={() => void onArchiveNote(revisitNote.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
            >
              归档
            </button>
          </div>
        </div>
      )}

      {activeNotes.length === 0 ? (
        <div className="card p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          暂无灵感
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleActiveNotes.map((note) => (
            <div key={note.id} className="card p-3.5 space-y-2.5">
              <div className="flex gap-3">
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                    {note.content}
                  </div>
                  {note.url && (
                    <button
                      type="button"
                      onClick={() => void onOpenUrl(note.url!)}
                      className="inline-flex items-center gap-1 text-xs font-medium break-all text-left"
                      style={{ color: 'var(--anime)' }}
                    >
                      <ExternalLink size={12} className="shrink-0" />
                      {note.url}
                    </button>
                  )}
                  <div className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                    {dayjs(note.createdAt).format('YYYY-MM-DD HH:mm')}
                  </div>
                </div>
                {note.imagePath && (
                  <AttachmentThumb
                    fileName={note.imagePath}
                    className="w-16 h-16"
                    onPreview={onPreviewImage}
                  />
                )}
              </div>

              <div className="flex items-center gap-2 pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  onClick={() => void onPromoteToTask(note)}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <CalendarPlus size={13} />
                  转日程
                </button>
                <button
                  type="button"
                  onClick={() => void onArchiveNote(note.id)}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                >
                  <Archive size={13} />
                  归档
                </button>
                <button
                  type="button"
                  onClick={() => void onDismissNote(note.id)}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 ml-auto"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 size={13} />
                  忽略
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {archivedNotes.length > 0 && (
        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs font-semibold px-1"
            style={{ color: 'var(--text-sub)' }}
          >
            已归档（{archivedNotes.length}） {showArchived ? '▲' : '▼'}
          </button>
          {showArchived &&
            archivedNotes.slice(0, 20).map((note) => (
              <div
                key={note.id}
                className="card p-3 opacity-85 text-sm space-y-2"
              >
                <div className="whitespace-pre-wrap break-words">{note.content}</div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void onRestoreNote(note.id)}
                    className="min-h-[36px] px-3 rounded-lg font-semibold"
                    style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                  >
                    恢复
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDismissNote(note.id)}
                    className="h-7 px-2.5 rounded-lg font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
