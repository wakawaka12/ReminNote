import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_PET_HIT_BOX, resolvePetPoseAsset } from '@shared/pet'
import type { AppState, PetSpriteAsset } from '@shared/types'

function PetSpriteRenderer({
  asset,
  mirrorX,
  proceduralBounce,
  dragging,
  dock
}: {
  asset: PetSpriteAsset
  mirrorX: boolean
  proceduralBounce: boolean
  dragging: boolean
  dock: AppState['petDock']
}): React.JSX.Element {
  const [frameIdx, setFrameIdx] = useState(0)

  useEffect(() => {
    setFrameIdx(0)
    if (asset.type !== 'sheet' || asset.frames <= 1) return
    const intervalMs = Math.max(33, Math.round(1000 / Math.max(1, asset.fps)))
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % asset.frames)
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [asset])

  const transformStyle = useMemo(
    () => (mirrorX ? 'scaleX(-1)' : undefined),
    [mirrorX]
  )
  const dockClass = dock === 'left' ? 'pet-dock-left' : dock === 'right' ? 'pet-dock-right' : ''
  const animClass = dragging
    ? 'pet-drag-swing'
    : proceduralBounce
      ? 'pet-bounce-walk'
      : dock === 'free'
        ? 'pet-breathe'
        : ''

  if (asset.type === 'video' && asset.url) {
    return (
      <div className={`w-full h-full flex items-end justify-center pet-sprite-layer ${dockClass} ${animClass}`}>
        <video
          src={asset.url}
          autoPlay
          loop
          muted
          playsInline
          className="w-full h-full object-contain pointer-events-none select-none"
          style={{ transform: transformStyle }}
        />
      </div>
    )
  }

  if (asset.type === 'sheet' && asset.url) {
    const frames = Math.max(1, asset.frames)
    const pct = frames > 1 ? (frameIdx / (frames - 1)) * 100 : 0
    return (
      <div className={`w-full h-full pet-sprite-layer ${dockClass}`}>
        <div
          className="w-full h-full bg-no-repeat pointer-events-none select-none"
          style={{
            backgroundImage: `url("${asset.url}")`,
            backgroundSize: `${frames * 100}% 100%`,
            backgroundPosition: `${pct}% 0%`,
            transform: transformStyle
          }}
        />
      </div>
    )
  }

  return (
    <div className={`w-full h-full flex items-end justify-center pet-sprite-layer ${dockClass} ${animClass}`}>
      {asset.url ? (
        <img
          src={asset.url}
          alt=""
          draggable={false}
          decoding="sync"
          className="w-full h-full object-contain pointer-events-none select-none"
          style={{ transform: transformStyle }}
        />
      ) : null}
    </div>
  )
}

export function PetView({ state }: { state: AppState }): React.JSX.Element {
  const skin = useMemo(
    () => state.petSkins.find((s) => s.id === state.petSkinId) ?? state.petSkins[0] ?? null,
    [state.petSkins, state.petSkinId]
  )
  const [blinking, setBlinking] = useState(false)
  const localHoveredRef = useRef(false)
  const draggingRef = useRef(false)
  const movedRef = useRef(false)
  const startPosRef = useRef({ x: 0, y: 0 })
  const lastInteractAtRef = useRef(0)
  const preloadedImgsRef = useRef<HTMLImageElement[]>([])

  // 切皮肤时预加载并 decode() 全部状态图常驻内存，消除 drag -> idle 切换短暂发糊
  useEffect(() => {
    if (!skin) {
      preloadedImgsRef.current = []
      return
    }
    const urls = new Set<string>()
    for (const asset of Object.values(skin.states)) {
      if (asset && asset.type === 'image' && asset.url) {
        urls.add(asset.url)
      }
    }
    const imgs: HTMLImageElement[] = []
    for (const url of urls) {
      const img = new Image()
      img.decoding = 'sync'
      img.src = url
      void img.decode().catch(() => {
        // 忽略个别解码异常
      })
      imgs.push(img)
    }
    preloadedImgsRef.current = imgs
  }, [skin?.id])

  // 自然随机眨眼（仅静息 idle 态触发）
  useEffect(() => {
    if (state.petPose !== 'idle' || !skin?.states.blink) {
      setBlinking(false)
      return
    }
    let blinkEnd: number | null = null
    const scheduleNext = (): number =>
      window.setTimeout(() => {
        setBlinking(true)
        blinkEnd = window.setTimeout(() => {
          setBlinking(false)
          nextTimer = scheduleNext()
        }, 160)
      }, 3200 + Math.random() * 2800)

    let nextTimer = scheduleNext()
    return () => {
      window.clearTimeout(nextTimer)
      if (blinkEnd !== null) window.clearTimeout(blinkEnd)
    }
  }, [state.petPose, skin?.id, skin?.states.blink])

  useEffect(() => {
    return () => {
      window.reminnote.petHoverChange(false)
      window.reminnote.petIgnoreMouse(true)
    }
  }, [])

  if (!skin) {
    return <div className="w-full h-full bg-transparent" />
  }

  const effectiveDock = state.petDragging ? 'free' : state.petDock
  const activePose =
    blinking && state.petPose === 'idle' && effectiveDock === 'free' ? 'blink' : state.petPose
  const resolved = resolvePetPoseAsset(skin, activePose, state.petFacing)
  const hitBox = skin.hitBox ?? DEFAULT_PET_HIT_BOX
  const hitBoxX =
    effectiveDock === 'left' ? 0 : effectiveDock === 'right' ? Math.max(0, 1 - hitBox.w) : hitBox.x
  const isQuietWatching = state.petContextScene === 'anime' && effectiveDock === 'free'

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return
    draggingRef.current = false
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // 忽略已释放的 pointer capture
    }
    window.reminnote.petDragEnd()
    if (!localHoveredRef.current) {
      window.reminnote.petIgnoreMouse(true)
      window.reminnote.petHoverChange(false)
    }

    if (movedRef.current) {
      movedRef.current = false
      return
    }

    // 彻底分离「AI 娘互动」与「打开侧边栏」：左键单击零延迟互动，中键/悬停卡片/右键菜单开侧边栏
    const now = Date.now()
    if (now - lastInteractAtRef.current < 160) return
    lastInteractAtRef.current = now
    const rect = e.currentTarget.getBoundingClientRect()
    const relY = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5
    const zone: 'head' | 'body' = relY <= hitBox.headRatio ? 'head' : 'body'
    void window.reminnote.petInteract(zone)
  }

  return (
    <div className="w-full h-full relative overflow-hidden bg-transparent select-none pointer-events-none">
      {/* 可视角色画布（留出 20px 透明边距，保证缩放/摇摆不裁边） */}
      <div
        className="absolute pointer-events-none"
        style={{ inset: '20px' }}
      >
        <PetSpriteRenderer
          asset={resolved.asset}
          mirrorX={resolved.mirrorX}
          proceduralBounce={resolved.proceduralBounce}
          dragging={state.petDragging}
          dock={effectiveDock}
        />

        {/* 未读提醒计数角标 */}
        {state.alerts.length > 0 && (
          <span
            className="absolute -top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold tabular flex items-center justify-center text-white pointer-events-none shadow-sm"
            style={{
              background: state.alerts[0]?.urgent
                ? 'var(--accent-urgent)'
                : state.alerts[0]?.kind === 'quota'
                  ? 'var(--accent-spark)'
                  : state.alerts[0]?.kind === 'anime'
                    ? 'var(--accent-anime)'
                    : 'var(--accent-task)'
            }}
          >
            {state.alerts.length}
          </span>
        )}

        {/* 安静陪看态小提示点 */}
        {isQuietWatching && state.alerts.length === 0 && (
          <span
            className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold text-white pointer-events-none"
            style={{ background: 'rgba(224, 90, 71, 0.85)' }}
          >
            陪看
          </span>
        )}

        {/* 摸头/喂食瞬时飘字 */}
        {state.petFx && (
          <div
            key={state.petFx.id}
            className="pet-float-fx absolute left-1/2 -top-2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap text-white pointer-events-none"
            style={{
              background:
                state.petFx.kind === 'heart'
                  ? 'rgba(244, 63, 94, 0.90)'
                  : state.petFx.kind === 'snack'
                    ? 'rgba(217, 119, 6, 0.92)'
                    : 'rgba(59, 130, 246, 0.90)'
            }}
          >
            {state.petFx.label}
          </div>
        )}
      </div>

      {/* 稳定胶囊命中盒：外围 20px 与透明边缘完全点透，禁用逐帧 Alpha 采样防晃动失焦 */}
      <div
        role="button"
        tabIndex={-1}
        aria-label={`${skin.name} 桌宠`}
        className={`absolute pointer-events-auto ${state.petDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{
          left: '20px',
          top: '20px',
          right: '20px',
          bottom: '20px',
          clipPath: `inset(${Math.round(hitBox.y * 100)}% ${Math.round((1 - hitBoxX - hitBox.w) * 100)}% ${Math.round((1 - hitBox.y - hitBox.h) * 100)}% ${Math.round(hitBoxX * 100)}% round 18px)`
        }}
        onMouseEnter={() => {
          localHoveredRef.current = true
          window.reminnote.petIgnoreMouse(false)
          window.reminnote.petHoverChange(true)
        }}
        onMouseLeave={() => {
          localHoveredRef.current = false
          if (draggingRef.current) return
          window.reminnote.petIgnoreMouse(true)
          window.reminnote.petHoverChange(false)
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
          window.reminnote.petIgnoreMouse(false)
          window.reminnote.petDragStart()
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          const dist = Math.hypot(
            e.clientX - startPosRef.current.x,
            e.clientY - startPosRef.current.y
          )
          if (dist >= 5) {
            movedRef.current = true
          }
          window.reminnote.petDragMove()
        }}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            void window.reminnote.setSideOpen(!state.sideOpen)
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          window.reminnote.petOpenMenu()
        }}
      />
    </div>
  )
}
