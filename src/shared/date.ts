import dayjs from 'dayjs'
import type { TaskKind } from './types'

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/**
 * 安全解析换日边界小时（保留合法的 0 = 00:00，避免 `Number(0) || 4` 误回退到 4）。
 */
export function parseDayBoundaryHour(raw: unknown, fallback = 4): number {
  if (raw === null || raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0 || n > 6) return fallback
  return Math.round(n)
}

/**
 * 计算当前时间对应的逻辑工作日（支持熬夜换日边界，默认 04:00）。
 * 例如 02:30 在 boundaryHour=4 时仍归属前一天。
 */
export function getWorkDate(now: Date = new Date(), boundaryHour = 4): string {
  const d = dayjs(now)
  const effective = d.hour() < boundaryHour ? d.subtract(1, 'day') : d
  return effective.format('YYYY-MM-DD')
}

export function shiftWorkDate(workDate: string, deltaDays: number): string {
  return dayjs(workDate).add(deltaDays, 'day').format('YYYY-MM-DD')
}

export function formatWorkDateLabel(workDate: string): string {
  const d = dayjs(workDate)
  return `${d.month() + 1}月${d.date()}日 ${WEEKDAY_NAMES[d.day()]}`
}

export function formatFullWorkDateLabel(workDate: string, todayWorkDate: string): string {
  const d = dayjs(workDate)
  const today = dayjs(todayWorkDate)
  if (d.year() !== today.year()) {
    return `${d.year()}年${d.month() + 1}月${d.date()}日 ${WEEKDAY_NAMES[d.day()]}`
  }
  return formatWorkDateLabel(workDate)
}

export function formatMonthHeader(workDate: string): string {
  const d = dayjs(workDate)
  return `${d.year()}年${d.month() + 1}月`
}

/**
 * 返回包含指定日期的周一至周日 7 天 YYYY-MM-DD 数组。
 */
export function getWeekDates(workDate: string): string[] {
  const d = dayjs(workDate)
  const dow = d.day()
  const offsetToMonday = dow === 0 ? -6 : 1 - dow
  const monday = d.add(offsetToMonday, 'day')
  return Array.from({ length: 7 }, (_, i) => monday.add(i, 'day').format('YYYY-MM-DD'))
}

/**
 * 返回指定年月（YYYY-MM）的 6×7 月历网格（周一至周日，共 42 天）。
 */
export function getMonthCalendarDates(yearMonth: string): string[] {
  const first = dayjs(`${yearMonth}-01`)
  const dow = first.day()
  const offsetToMonday = dow === 0 ? -6 : 1 - dow
  const start = first.add(offsetToMonday, 'day')
  return Array.from({ length: 42 }, (_, i) => start.add(i, 'day').format('YYYY-MM-DD'))
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  return dayjs(`${yearMonth}-01`).add(deltaMonths, 'month').format('YYYY-MM')
}

export function formatShortWorkDate(workDate: string, todayWorkDate: string): string {
  if (workDate === todayWorkDate) return '今天'
  if (workDate === shiftWorkDate(todayWorkDate, 1)) return '明天'
  if (workDate === shiftWorkDate(todayWorkDate, 2)) return '后天'
  if (workDate === shiftWorkDate(todayWorkDate, -1)) return '昨天'
  const d = dayjs(workDate)
  return `${d.month() + 1}月${d.date()}日`
}

function formatSingleClock(hhmm: string, boundaryHour: number): string {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!match) return hhmm
  const hour = Number(match[1])
  if (hour < boundaryHour) {
    return `${hhmm} (${String(hour + 24).padStart(2, '0')}:${match[2]})`
  }
  return hhmm
}

export function formatTaskTimeLabel(
  kind: TaskKind,
  startTime: string | null,
  endTime: string | null,
  boundaryHour = 4
): string {
  if (kind === 'anytime' || !startTime) return '全天'
  if (kind === 'range' && endTime) {
    return `${formatSingleClock(startTime, boundaryHour)}–${formatSingleClock(endTime, boundaryHour)}`
  }
  return formatSingleClock(startTime, boundaryHour)
}

/**
 * 将 HH:mm 转为熬夜逻辑日内的分钟数：小于换日边界的时间（如 01:00 < 04:00）视为次日凌晨（25:00 = 1500 分），
 * 确保时间轴按真实作息顺序排列（12:30 → 17:30 → 01:00 (25:00)）。
 */
export function getLogicalTimeMinutes(
  startTime: string | null | undefined,
  boundaryHour = 4
): number {
  if (!startTime) return 99 * 60
  const m = /^(\d{2}):(\d{2})$/.exec(startTime.trim())
  if (!m) return 99 * 60
  const hour = Number(m[1])
  const min = Number(m[2])
  const logicalHour = hour < boundaryHour ? hour + 24 : hour
  return logicalHour * 60 + min
}

export function compareTasksByLogicalTime(
  a: { status: string; kind: string; startTime: string | null; createdAt: number },
  b: { status: string; kind: string; startTime: string | null; createdAt: number },
  boundaryHour = 4
): number {
  if (a.status !== b.status) return a.status === 'open' ? -1 : 1
  const aAny = a.kind === 'anytime' ? 1 : 0
  const bAny = b.kind === 'anytime' ? 1 : 0
  if (aAny !== bAny) return aAny - bAny
  const diff =
    getLogicalTimeMinutes(a.startTime, boundaryHour) -
    getLogicalTimeMinutes(b.startTime, boundaryHour)
  if (diff !== 0) return diff
  return a.createdAt - b.createdAt
}

export function formatRelativeSparkTime(createdAt: number, now: Date = new Date()): string {
  const diffMs = now.getTime() - createdAt
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return '刚刚'

  const created = dayjs(createdAt)
  const current = dayjs(now)
  const createdDay = created.startOf('day')
  const currentDay = current.startOf('day')
  const dayDiff = currentDay.diff(createdDay, 'day')

  if (dayDiff <= 0) return `今天 ${created.format('HH:mm')}`
  if (dayDiff === 1) return `昨天 ${created.format('HH:mm')}`
  if (dayDiff <= 30) return `${dayDiff} 天前你想到过…`
  return created.format('YYYY-MM-DD')
}
