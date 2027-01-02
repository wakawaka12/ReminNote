import React, { useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useBackHandler } from '../lib/backHandler'

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))
const QUICK_MINUTES = ['00', '15', '30', '45']

function buildMonthCells(monthStart: dayjs.Dayjs): Array<{ date: string; day: number; inMonth: boolean }> {
  const firstDow = (monthStart.day() + 6) % 7 // 周一=0
  const gridStart = monthStart.subtract(firstDow, 'day')
  return Array.from({ length: 42 }, (_, idx) => {
    const d = gridStart.add(idx, 'day')
    return {
      date: d.format('YYYY-MM-DD'),
      day: d.date(),
      inMonth: d.month() === monthStart.month()
    }
  })
}

export function MobileDatePickerButton({
  value,
  onChange,
  todayDate,
  displayMode = 'short',
  className = ''
}: {
  value: string
  onChange: (val: string) => void
  todayDate?: string
  displayMode?: 'short' | 'full'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [viewMonth, setViewMonth] = useState(() => dayjs(value || undefined).startOf('month'))

  useBackHandler(open, () => setOpen(false), 90)

  useEffect(() => {
    if (open) {
      setViewMonth(dayjs(value || undefined).startOf('month'))
    }
  }, [open, value])

  const cells = useMemo(() => buildMonthCells(viewMonth), [viewMonth])
  const today = todayDate || dayjs().format('YYYY-MM-DD')
  const label = dayjs(value).isValid()
    ? displayMode === 'full'
      ? dayjs(value).format('YYYY-MM-DD')
      : dayjs(value).format('M月D日')
    : value

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex items-center gap-1.5 tabular btn-press ${className}`}
        style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
      >
        <CalendarDays size={13} style={{ color: 'var(--text-sub)' }} className="shrink-0" />
        <span>{label}</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择日期"
            className="w-full max-w-lg rounded-t-[24px] p-4 pt-2.5 space-y-3 safe-bottom"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto" style={{ background: 'var(--border-strong)' }} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setViewMonth((m) => m.subtract(1, 'month'))}
                  className="w-9 h-9 rounded-xl flex items-center justify-center btn-press"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                  aria-label="上个月"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="min-w-[96px] text-center text-[15px] font-bold tabular">
                  {viewMonth.format('YYYY年M月')}
                </span>
                <button
                  type="button"
                  onClick={() => setViewMonth((m) => m.add(1, 'month'))}
                  className="w-9 h-9 rounded-xl flex items-center justify-center btn-press"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                  aria-label="下个月"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onChange(today)
                    setOpen(false)
                  }}
                  className="h-8 px-3 rounded-full text-xs font-semibold btn-press"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 rounded-full flex items-center justify-center"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                  aria-label="关闭"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {WEEK_LABELS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {cells.map((cell) => {
                const selected = cell.date === value
                const isToday = cell.date === today
                return (
                  <button
                    key={cell.date}
                    type="button"
                    onClick={() => {
                      onChange(cell.date)
                      setOpen(false)
                    }}
                    className="h-10 rounded-xl text-[14px] font-semibold tabular btn-press flex items-center justify-center"
                    style={{
                      background: selected
                        ? 'var(--accent)'
                        : isToday
                          ? 'var(--accent-soft)'
                          : 'transparent',
                      color: selected
                        ? 'var(--on-accent)'
                        : isToday
                          ? 'var(--accent)'
                          : cell.inMonth
                            ? 'var(--text)'
                            : 'var(--text-muted)',
                      opacity: cell.inMonth || selected ? 1 : 0.45
                    }}
                  >
                    {cell.day}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export function MobileTimePickerButton({
  value,
  onChange,
  title = '选择时间',
  className = ''
}: {
  value: string
  onChange: (val: string) => void
  title?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [hour, setHour] = useState('09')
  const [minute, setMinute] = useState('00')
  const hourListRef = useRef<HTMLDivElement | null>(null)
  const minuteListRef = useRef<HTMLDivElement | null>(null)

  useBackHandler(open, () => setOpen(false), 90)

  useEffect(() => {
    if (!open) return
    const match = value.match(/^(\d{2}):(\d{2})$/)
    const h = match ? match[1] : '09'
    const m = match ? match[2] : '00'
    setHour(h)
    setMinute(m)

    const raf = requestAnimationFrame(() => {
      const hEl = hourListRef.current?.querySelector(`[data-val="${h}"]`) as HTMLElement | null
      const mEl = minuteListRef.current?.querySelector(`[data-val="${m}"]`) as HTMLElement | null
      hEl?.scrollIntoView({ block: 'center' })
      mEl?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(raf)
  }, [open, value])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`tabular font-semibold btn-press ${className}`}
        style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
      >
        {value || '09:00'}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="w-full max-w-lg rounded-t-[24px] p-4 pt-2.5 space-y-3 safe-bottom"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto" style={{ background: 'var(--border-strong)' }} />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
              >
                取消
              </button>
              <div className="text-center">
                <div className="text-[13px] font-bold">{title}</div>
                <div className="text-[11px] tabular" style={{ color: 'var(--accent)' }}>
                  {hour}:{minute}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChange(`${hour}:${minute}`)
                  setOpen(false)
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold btn-press"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                确定
              </button>
            </div>

            <div className="flex items-center justify-center gap-2">
              {QUICK_MINUTES.map((qm) => (
                <button
                  key={qm}
                  type="button"
                  onClick={() => {
                    setMinute(qm)
                    const el = minuteListRef.current?.querySelector(`[data-val="${qm}"]`) as HTMLElement | null
                    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
                  }}
                  className="px-3 py-1 rounded-full text-xs font-semibold tabular btn-press"
                  style={{
                    background: minute === qm ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                    color: minute === qm ? 'var(--accent)' : 'var(--text-sub)'
                  }}
                >
                  :{qm}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <div className="text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  时
                </div>
                <div
                  ref={hourListRef}
                  className="h-48 overflow-y-auto rounded-2xl p-1.5 space-y-1 snap-y snap-mandatory"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  {HOURS.map((h) => {
                    const active = h === hour
                    return (
                      <button
                        key={h}
                        type="button"
                        data-val={h}
                        onClick={() => setHour(h)}
                        className="w-full h-9 rounded-xl text-[15px] font-semibold tabular btn-press snap-center"
                        style={{
                          background: active ? 'var(--accent)' : 'transparent',
                          color: active ? 'var(--on-accent)' : 'var(--text)'
                        }}
                      >
                        {h}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  分
                </div>
                <div
                  ref={minuteListRef}
                  className="h-48 overflow-y-auto rounded-2xl p-1.5 space-y-1 snap-y snap-mandatory"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  {MINUTES.map((m) => {
                    const active = m === minute
                    return (
                      <button
                        key={m}
                        type="button"
                        data-val={m}
                        onClick={() => setMinute(m)}
                        className="w-full h-9 rounded-xl text-[15px] font-semibold tabular btn-press snap-center"
                        style={{
                          background: active ? 'var(--accent)' : 'transparent',
                          color: active ? 'var(--on-accent)' : 'var(--text)'
                        }}
                      >
                        {m}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export function MobileSelectButton<T extends string>({
  value,
  options,
  onChange,
  title = '选择',
  className = ''
}: {
  value: T
  options: Array<{ id: T; label: string }>
  onChange: (val: T) => void
  title?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  useBackHandler(open, () => setOpen(false), 90)

  const currentLabel = options.find((o) => o.id === value)?.label || ''

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex items-center gap-1 btn-press ${className}`}
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          color: 'var(--text-sub)'
        }}
      >
        <span>{currentLabel}</span>
        <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="w-full max-w-lg rounded-t-[24px] p-4 space-y-2.5 safe-bottom max-h-[70vh] overflow-y-auto"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <span className="text-[15px] font-bold">{title}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-1">
              {options.map((o) => {
                const active = o.id === value
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      onChange(o.id)
                      setOpen(false)
                    }}
                    className="w-full h-11 px-3.5 rounded-xl flex items-center justify-between text-[14px] font-semibold btn-press"
                    style={{
                      background: active ? 'var(--anime-soft)' : 'transparent',
                      color: active ? 'var(--anime)' : 'var(--text)'
                    }}
                  >
                    <span>{o.label}</span>
                    {active && <Check size={16} />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
