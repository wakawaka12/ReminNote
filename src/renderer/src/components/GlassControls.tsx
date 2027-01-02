import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Clock } from 'lucide-react'

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function normalizeTimeValue(value: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(value)
  if (!m) return '00:00'
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return '00:00'
  return `${m[1]}:${m[2]}`
}

/**
 * 全局毛玻璃 Tooltip 层：接管所有 [data-tip] 属性，
 * 替换会违和三套毛玻璃皮肤的 Chromium 原生黑/白 title 提示框。
 */
export function GlassTooltipLayer(): React.JSX.Element | null {
  const [active, setActive] = useState<{ text: string; rect: DOMRect } | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false
  })
  const tipRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<number | null>(null)
  const targetRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const clearTimer = (): void => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    const hide = (): void => {
      clearTimer()
      targetRef.current = null
      setActive(null)
      setPos({ left: 0, top: 0, ready: false })
    }

    const showTipFor = (el: HTMLElement | null): void => {
      if (!el) {
        if (targetRef.current) hide()
        return
      }
      const text = el.getAttribute('data-tip')
      if (!text) {
        hide()
        return
      }
      if (targetRef.current === el) return
      clearTimer()
      targetRef.current = el
      setActive(null)
      setPos({ left: 0, top: 0, ready: false })
      timerRef.current = window.setTimeout(() => {
        if (targetRef.current === el && el.isConnected) {
          const latest = el.getAttribute('data-tip')
          if (latest) {
            setActive({ text: latest, rect: el.getBoundingClientRect() })
          }
        }
      }, 300)
    }

    const handleMouseOver = (e: MouseEvent): void => {
      const raw = e.target as HTMLElement | null
      const el = raw?.closest?.('[data-tip]') as HTMLElement | null
      showTipFor(el)
    }

    const handleFocusIn = (e: FocusEvent): void => {
      const raw = e.target as HTMLElement | null
      const el = raw?.closest?.('[data-tip]') as HTMLElement | null
      if (el) showTipFor(el)
    }

    const handleMouseOut = (e: MouseEvent): void => {
      if (!targetRef.current) return
      const related = e.relatedTarget as Node | null
      if (related && targetRef.current.contains(related)) return
      hide()
    }

    const handleFocusOut = (e: FocusEvent): void => {
      if (!targetRef.current) return
      const related = e.relatedTarget as Node | null
      if (related && targetRef.current.contains(related)) return
      hide()
    }

    const handleEscape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') hide()
    }

    document.addEventListener('mouseover', handleMouseOver)
    document.addEventListener('mouseout', handleMouseOut)
    document.addEventListener('focusin', handleFocusIn)
    document.addEventListener('focusout', handleFocusOut)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('scroll', hide, true)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener('blur', hide)

    return () => {
      clearTimer()
      document.removeEventListener('mouseover', handleMouseOver)
      document.removeEventListener('mouseout', handleMouseOut)
      document.removeEventListener('focusin', handleFocusIn)
      document.removeEventListener('focusout', handleFocusOut)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('scroll', hide, true)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (!active || !tipRef.current) return
    const tipRect = tipRef.current.getBoundingClientRect()
    const { rect } = active
    const margin = 8
    const gap = 6
    const maxLeft = Math.max(margin, window.innerWidth - tipRect.width - margin)
    const left = clamp(rect.left + rect.width / 2 - tipRect.width / 2, margin, maxLeft)
    let top = rect.bottom + gap
    if (top + tipRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - tipRect.height - gap)
    }
    setPos({ left: Math.round(left), top: Math.round(top), ready: true })
  }, [active])

  if (!active) return null

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="fixed pointer-events-none z-[9999] glass-tooltip px-2 py-1 rounded-[7px] text-[11px] leading-snug max-w-[240px] whitespace-pre-wrap tabular"
      style={{
        left: pos.left,
        top: pos.top,
        color: 'var(--text-main)',
        opacity: pos.ready ? 1 : 0
      }}
    >
      {active.text}
    </div>,
    document.body
  )
}

export type GlassSelectOption<T extends string | number> = {
  value: T
  label: string
}

/**
 * 主题化毛玻璃下拉选择器：使用 Portal 渲染菜单，避免被卡片 overflow 裁切。
 */
export function GlassSelect<T extends string | number>({
  value,
  options,
  onChange,
  tip,
  className = '',
  minWidth = 72
}: {
  value: T
  options: GlassSelectOption<T>[]
  onChange: (value: T) => void
  tip?: string
  className?: string
  minWidth?: number
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ left: number; top: number; width: number; ready: boolean }>({
    left: 0,
    top: 0,
    width: minWidth,
    ready: false
  })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const currentLabel = options.find((o) => o.value === value)?.label ?? String(value)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    const handleScroll = (e: Event): void => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return
      setOpen(false)
    }
    const handleResize = (): void => setOpen(false)

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    document.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
      document.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const menuRect = menuRef.current.getBoundingClientRect()
    const width = Math.max(minWidth, rect.width, menuRect.width)
    const margin = 8
    const gap = 4
    const maxLeft = Math.max(margin, window.innerWidth - width - margin)
    const left = clamp(rect.left, margin, maxLeft)
    let top = rect.bottom + gap
    if (top + menuRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - menuRect.height - gap)
    }
    setCoords({ left: Math.round(left), top: Math.round(top), width: Math.round(width), ready: true })
  }, [open, minWidth])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        data-tip={tip}
        aria-label={tip}
        className={`px-2 py-1 rounded-[6px] border text-xs inline-flex items-center justify-between gap-1 cursor-pointer transition-colors ${className}`}
        style={{
          background: open ? 'var(--ctrl-hover)' : 'var(--ctrl-bg)',
          borderColor: open ? 'var(--accent-task)' : 'var(--card-border)',
          color: 'var(--text-main)'
        }}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          size={11}
          strokeWidth={1.75}
          className="shrink-0 opacity-70 transition-transform"
          style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[9990] glass-popover rounded-[9px] p-1 max-h-[220px] overflow-y-auto soft-scroll"
            style={{
              left: coords.left,
              top: coords.top,
              minWidth: coords.width,
              opacity: coords.ready ? 1 : 0
            }}
          >
            {options.map((opt) => {
              const selected = opt.value === value
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={`w-full text-left px-2 py-1 rounded-[6px] text-xs cursor-pointer tabular whitespace-nowrap ${
                    selected ? 'font-semibold' : 'calendar-day-btn'
                  }`}
                  style={{
                    background: selected ? 'var(--accent-task-soft)' : 'transparent',
                    color: selected ? 'var(--accent-task-text)' : 'var(--text-main)'
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}

/**
 * 主题化毛玻璃时间选择器：两列滚动选择 HH:mm，替换原生深灰时间弹窗。
 */
export function GlassTimePicker({
  value,
  onChange,
  tip,
  className = ''
}: {
  value: string
  onChange: (hhmm: string) => void
  tip?: string
  className?: string
}): React.JSX.Element {
  const safeValue = normalizeTimeValue(value)
  const [curHour, curMin] = safeValue.split(':')
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false
  })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const activeHourRef = useRef<HTMLButtonElement>(null)
  const activeMinRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        panelRef.current &&
        !panelRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    const handleScroll = (e: Event): void => {
      if (panelRef.current && panelRef.current.contains(e.target as Node)) return
      setOpen(false)
    }
    const handleResize = (): void => setOpen(false)

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    document.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
      document.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !panelRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const panelRect = panelRef.current.getBoundingClientRect()
    const margin = 8
    const gap = 4
    const maxLeft = Math.max(margin, window.innerWidth - panelRect.width - margin)
    const left = clamp(rect.left, margin, maxLeft)
    let top = rect.bottom + gap
    if (top + panelRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - panelRect.height - gap)
    }
    setCoords({ left: Math.round(left), top: Math.round(top), ready: true })
    activeHourRef.current?.scrollIntoView({ block: 'center' })
    activeMinRef.current?.scrollIntoView({ block: 'center' })
  }, [open])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        data-tip={tip}
        aria-label={tip}
        className={`px-2 py-1 rounded-[6px] border text-xs tabular inline-flex items-center gap-1.5 cursor-pointer transition-colors ${className}`}
        style={{
          background: open ? 'var(--ctrl-hover)' : 'var(--ctrl-bg)',
          borderColor: open ? 'var(--accent-task)' : 'var(--card-border)',
          color: 'var(--text-main)'
        }}
      >
        <span>{safeValue}</span>
        <Clock size={11} strokeWidth={1.75} className="opacity-70 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[9990] glass-popover rounded-[10px] p-2 w-[144px]"
            style={{
              left: coords.left,
              top: coords.top,
              opacity: coords.ready ? 1 : 0
            }}
          >
            <div className="grid grid-cols-2 gap-1.5 mb-1">
              <div
                className="text-center text-[10px] font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                时
              </div>
              <div
                className="text-center text-[10px] font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                分
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="h-[176px] overflow-y-auto soft-scroll space-y-0.5 pr-0.5">
                {HOURS.map((h) => {
                  const selected = h === curHour
                  return (
                    <button
                      key={h}
                      ref={selected ? activeHourRef : undefined}
                      type="button"
                      onClick={() => onChange(`${h}:${curMin}`)}
                      className={`w-full h-6 rounded-[6px] text-xs tabular cursor-pointer ${
                        selected ? 'font-semibold' : 'calendar-day-btn'
                      }`}
                      style={{
                        background: selected ? 'var(--accent-task)' : 'transparent',
                        color: selected ? '#FFFFFF' : 'var(--text-main)'
                      }}
                    >
                      {h}
                    </button>
                  )
                })}
              </div>
              <div className="h-[176px] overflow-y-auto soft-scroll space-y-0.5 pr-0.5">
                {MINUTES.map((m) => {
                  const selected = m === curMin
                  return (
                    <button
                      key={m}
                      ref={selected ? activeMinRef : undefined}
                      type="button"
                      onClick={() => onChange(`${curHour}:${m}`)}
                      className={`w-full h-6 rounded-[6px] text-xs tabular cursor-pointer ${
                        selected ? 'font-semibold' : 'calendar-day-btn'
                      }`}
                      style={{
                        background: selected ? 'var(--accent-task)' : 'transparent',
                        color: selected ? '#FFFFFF' : 'var(--text-main)'
                      }}
                    >
                      {m}
                    </button>
                  )
                })}
              </div>
            </div>
            <div
              className="pt-1.5 mt-1.5 border-t flex justify-end"
              style={{ borderColor: 'var(--card-border)' }}
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2.5 py-0.5 rounded-[5px] text-[11px] font-semibold cursor-pointer"
                style={{
                  background: 'var(--accent-task-soft)',
                  color: 'var(--accent-task-text)'
                }}
              >
                确定
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
