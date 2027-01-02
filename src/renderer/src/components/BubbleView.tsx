import { useEffect, useRef, useState } from 'react'
import { Bell, Clock, Gauge } from 'lucide-react'
import type { AppState } from '@shared/types'
import { AnimeAvatar } from './posters'

export function BubbleView({ state }: { state: AppState }): React.JSX.Element {
  const [localHovered, setLocalHovered] = useState(false)
  const localHoveredRef = useRef(false)
  const draggingRef = useRef(false)
  const movedRef = useRef(false)
  const startPosRef = useRef({ x: 0, y: 0 })

  const cur = state.alerts[0]
  const isAnime = cur?.kind === 'anime'
  const isQuota = cur?.kind === 'quota'
  const isUrgent = Boolean(cur?.urgent)
  const ringClass = isUrgent ? 'ring-urgent' : isQuota ? 'ring-spark' : isAnime ? 'ring-anime' : 'ring-task'

  useEffect(() => {
    return () => {
      window.reminnote.setBubbleHover('orb', false)
      window.reminnote.setBubbleIgnoreMouse(true)
    }
  }, [])

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (!draggingRef.current) return
    draggingRef.current = false
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // 忽略已释放的 pointer capture
    }
    window.reminnote.bubbleDragEnd()
    if (!localHoveredRef.current) {
      window.reminnote.setBubbleIgnoreMouse(true)
      window.reminnote.setBubbleHover('orb', false)
    }
  }

  const effectiveDock = state.bubbleDragging ? 'free' : state.bubbleDock
  const badgeSideClass = effectiveDock === 'left' ? 'left-0' : 'right-0'

  return (
    <div className="w-full h-full flex items-center justify-center overflow-hidden bg-transparent select-none">
      <div className="relative">
        {/* 仅在气泡本体上绑定悬停、自由拖拽与双击命中，避免透明边距误触发 */}
        <button
          type="button"
          aria-label="可自由拖动到桌面任意位置并自动吸附左右边缘半藏；悬停片刻展开快捷卡片，双击展开完整侧边小窗"
          onMouseEnter={() => {
            localHoveredRef.current = true
            setLocalHovered(true)
            window.reminnote.setBubbleIgnoreMouse(false)
            window.reminnote.setBubbleHover('orb', true)
          }}
          onMouseLeave={() => {
            localHoveredRef.current = false
            setLocalHovered(false)
            if (draggingRef.current) return
            window.reminnote.setBubbleIgnoreMouse(true)
            window.reminnote.setBubbleHover('orb', false)
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            draggingRef.current = true
            movedRef.current = false
            startPosRef.current = { x: e.clientX, y: e.clientY }
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // 忽略 capture 异常
            }
            window.reminnote.setBubbleIgnoreMouse(false)
            window.reminnote.bubbleDragStart()
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return
            const dist = Math.hypot(
              e.clientX - startPosRef.current.x,
              e.clientY - startPosRef.current.y
            )
            if (dist >= 5) movedRef.current = true
            window.reminnote.bubbleDragMove()
          }}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onDoubleClick={() => {
            if (movedRef.current) return
            void window.reminnote.setSideOpen(true)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            window.reminnote.petOpenMenu()
          }}
          className={`bubble-orb cursor-grab active:cursor-grabbing dock-${effectiveDock} ${
            state.bubbleDragging ? 'dragging' : ''
          } ${cur ? 'has-alert' : ''} ${
            localHovered || state.bubbleExpanded ? 'hovered' : ''
          } ${cur ? ringClass : ''}`}
        >
          {cur ? (
            isAnime && (cur.poster || cur.posterUrl) ? (
              <AnimeAvatar id={cur.poster ?? 'frieren'} posterUrl={cur.posterUrl} />
            ) : isQuota ? (
              <Gauge
                size={22}
                strokeWidth={2}
                style={{
                  color: isUrgent ? 'var(--accent-urgent-text)' : 'var(--accent-spark-text)'
                }}
              />
            ) : (
              <Bell
                size={22}
                strokeWidth={2}
                style={{
                  color: isUrgent ? 'var(--accent-urgent-text)' : 'var(--accent-task-text)'
                }}
              />
            )
          ) : (
            <Clock size={22} strokeWidth={1.9} style={{ color: 'var(--accent-task-text)' }} />
          )}
        </button>

        {state.alerts.length > 1 && (
          <span
            className={`absolute -top-0.5 ${badgeSideClass} px-1.5 min-w-[18px] h-[18px] rounded-full text-xs font-semibold tabular flex items-center justify-center text-white pointer-events-none`}
            style={{
              background: isUrgent
                ? 'var(--accent-urgent)'
                : isQuota
                  ? 'var(--accent-spark)'
                  : 'var(--accent-task)'
            }}
          >
            {state.alerts.length}
          </span>
        )}
      </div>
    </div>
  )
}
