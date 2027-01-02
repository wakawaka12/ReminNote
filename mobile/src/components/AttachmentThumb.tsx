import React, { useEffect, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { getAttachmentBlob } from '../lib/db'

type Props = {
  fileName: string
  className?: string
  onPreview: (url: string) => void
}

export function AttachmentThumb({ fileName, className = 'w-12 h-12', onPreview }: Props) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    void getAttachmentBlob(fileName).then((blob) => {
      if (!active || !blob) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [fileName])

  if (!url) {
    return (
      <div
        className={`${className} rounded-xl flex items-center justify-center shrink-0`}
        style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
      >
        <ImageIcon size={16} />
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onPreview(url)
      }}
      className={`${className} rounded-xl overflow-hidden shrink-0 border btn-press`}
      style={{ borderColor: 'var(--border)' }}
      aria-label="预览图片"
    >
      <img src={url} alt="" className="w-full h-full object-cover" />
    </button>
  )
}
