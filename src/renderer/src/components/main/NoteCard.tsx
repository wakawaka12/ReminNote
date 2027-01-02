import { ExternalLink } from 'lucide-react'
import { formatRelativeSparkTime } from '@shared/date'
import type { NoteItem } from '@shared/types'
import { getAssetUrl } from './constants'

export function NoteCard({
  note,
  onPreviewImage
}: {
  note: NoteItem
  onPreviewImage?: (url: string) => void
}): React.JSX.Element {
  return (
    <div className="glass-card bar-left bar-spark p-3.5 pl-4 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold" style={{ color: 'var(--accent-spark-text)' }}>
          {formatRelativeSparkTime(note.createdAt)}
        </span>
        {note.url && (
          <button
            type="button"
            onClick={() => void window.reminnote.openExternalUrl(note.url!)}
            className="flex items-center gap-1 hover:underline cursor-pointer"
            style={{ color: 'var(--accent-task-text)' }}
            data-tip="打开链接"
          >
            <ExternalLink size={12} strokeWidth={1.75} />
            链接
          </button>
        )}
      </div>

      <div className="text-[13px] whitespace-pre-wrap break-words leading-relaxed">
        {note.content}
      </div>

      {note.imagePath && (
        <img
          src={getAssetUrl(note.imagePath)}
          alt="闪念截图"
          onClick={() => onPreviewImage?.(getAssetUrl(note.imagePath!))}
          className="max-h-40 w-fit rounded-[8px] object-cover border cursor-zoom-in"
          style={{ borderColor: 'var(--card-border)' }}
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1 mt-auto">
        <button
          type="button"
          onClick={() => void window.reminnote.promoteNoteToTask(note.id)}
          className="px-2.5 py-1 rounded-[7px] text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
        >
          转计划
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.archiveNoteToMarkdown(note.id)}
          className="px-2.5 py-1 rounded-[7px] text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
        >
          归档 MD
        </button>
        <button
          type="button"
          onClick={() => void window.reminnote.dismissNote(note.id)}
          className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
        >
          划掉
        </button>
      </div>
    </div>
  )
}
