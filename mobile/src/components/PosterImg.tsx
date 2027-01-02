import React, { useEffect, useMemo, useState } from 'react'
import { Tv } from 'lucide-react'
import { buildPosterCandidateUrls } from '@shared/anime'

type Props = {
  posterUrl: string | null | undefined
  title: string
  className?: string
}

export function PosterImg({ posterUrl, title, className = 'w-14 h-20' }: Props) {
  const candidates = useMemo(() => buildPosterCandidateUrls(posterUrl), [posterUrl])
  const [idx, setIdx] = useState(0)

  useEffect(() => {
    setIdx(0)
  }, [posterUrl])

  const src = candidates[idx] ?? null

  if (!src) {
    return (
      <div
        className={`${className} rounded-xl flex items-center justify-center shrink-0`}
        style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
      >
        <Tv size={18} />
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={title}
      loading="lazy"
      onError={() => {
        if (idx + 1 < candidates.length) {
          setIdx((v) => v + 1)
        } else {
          setIdx(candidates.length)
        }
      }}
      className={`${className} rounded-xl object-cover shrink-0`}
      style={{ background: 'var(--surface-subtle)' }}
    />
  )
}
