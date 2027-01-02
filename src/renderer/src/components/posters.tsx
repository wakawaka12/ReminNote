import { useMemo, useState } from 'react'
import { buildPosterCandidateUrls, normalizePosterUrl } from '@shared/anime'
import type { PosterKey } from '@shared/types'

export function AnimePoster({
  id,
  posterUrl,
  width = 40,
  height = 54
}: {
  id: PosterKey
  posterUrl?: string | null
  width?: number
  height?: number
}): React.JSX.Element {
  const candidates = useMemo(() => {
    const normalized = normalizePosterUrl(posterUrl)
    if (!normalized) return []
    const localProxy = `remin-asset://poster/?url=${encodeURIComponent(normalized)}`
    return [localProxy, ...buildPosterCandidateUrls(normalized)]
  }, [posterUrl])
  const urlKey = posterUrl ?? ''
  const [attempt, setAttempt] = useState<{ key: string; idx: number }>({ key: urlKey, idx: 0 })
  const currentIdx = attempt.key === urlKey ? attempt.idx : 0
  const activeUrl = candidates[currentIdx] ?? null

  if (activeUrl) {
    return (
      <img
        src={activeUrl}
        alt="番剧封面"
        width={width}
        height={height}
        referrerPolicy="no-referrer"
        onError={() => setAttempt({ key: urlKey, idx: currentIdx + 1 })}
        style={{ width, height }}
        className="rounded-[6px] object-cover block shrink-0 bg-slate-800/40"
      />
    )
  }

  if (id === 'dandadan') {
    return (
      <svg width={width} height={height} viewBox="0 0 120 160" className="rounded-[6px] block shrink-0">
        <rect width="120" height="160" rx="10" fill="#111328" />
        <polygon points="0,108 120,26 120,76 0,156" fill="#EC4899" opacity="0.82" />
        <polygon points="0,58 120,118 120,148 0,92" fill="#22D3EE" opacity="0.58" />
        <ellipse cx="62" cy="48" rx="34" ry="11" fill="#F8FAFC" />
        <ellipse cx="62" cy="42" rx="15" ry="9" fill="#22D3EE" />
        <path d="M40 128 L46 92 L58 104 L74 104 L86 92 L92 128 Q66 144 40 128 Z" fill="#F8FAFC" />
      </svg>
    )
  }
  if (id === 'frieren') {
    return (
      <svg width={width} height={height} viewBox="0 0 120 160" className="rounded-[6px] block shrink-0">
        <rect width="120" height="160" rx="10" fill="#1E293B" />
        <circle cx="60" cy="42" r="20" fill="#FDE68A" />
        <circle cx="67" cy="37" r="17" fill="#1E293B" />
        <line x1="60" y1="68" x2="60" y2="146" stroke="#E2E8F0" strokeWidth="4" strokeLinecap="round" />
        <circle cx="60" cy="68" r="6" fill="#60A5FA" />
      </svg>
    )
  }
  return (
    <svg width={width} height={height} viewBox="0 0 120 160" className="rounded-[6px] block shrink-0">
      <rect width="120" height="160" rx="10" fill="#1C1917" />
      <path d="M28 142 Q60 66 92 142 Z" fill="#F59E0B" />
      <ellipse cx="60" cy="116" rx="30" ry="18" fill="#44403C" stroke="#D6D3D1" strokeWidth="3" />
      <path d="M46 42 Q60 22 74 42 Q60 48 46 42 Z" fill="#34D399" />
    </svg>
  )
}

export function AnimeAvatar({
  id,
  posterUrl
}: {
  id: PosterKey
  posterUrl?: string | null
}): React.JSX.Element {
  return (
    <div className="w-full h-full overflow-hidden">
      <AnimePoster id={id} posterUrl={posterUrl} width={56} height={56} />
    </div>
  )
}
