import * as chrono from 'chrono-node'
import dayjs from 'dayjs'
import { formatShortWorkDate, formatTaskTimeLabel, getWorkDate, shiftWorkDate } from './date'
import { getNextRepeatWorkDate } from './scheduler'
import type { TaskKind, TaskRepeatRule } from './types'

export type ParsedCapture = {
  suggestedMode: 'task' | 'spark'
  title: string
  kind: TaskKind
  workDate: string
  startTime: string | null
  endTime: string | null
  repeatRule: TaskRepeatRule
  urgent: boolean
  url: string | null
  isPastTime: boolean
  previewLabel: string
}

const REPEAT_LABEL: Record<TaskRepeatRule, string> = {
  none: '',
  daily: '每天',
  weekday: '工作日',
  weekly: '每周'
}

const CN_NUM_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10
}

function parseCnNumber(token: string): number {
  if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token)
  if (token === '半') return 0.5
  if (token === '十') return 10
  if (token.startsWith('十')) return 10 + (CN_NUM_MAP[token[1]] ?? 0)
  if (token.endsWith('十')) return (CN_NUM_MAP[token[0]] ?? 0) * 10
  if (token.includes('十')) {
    const [a, b] = token.split('十')
    return (CN_NUM_MAP[a] ?? 0) * 10 + (CN_NUM_MAP[b] ?? 0)
  }
  return CN_NUM_MAP[token] ?? 0
}

const UNIT_MINUTES_RE =
  /(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3}|半)\s*(个半|个)?\s*(weeks?|wks?|w(?![a-zA-Z])|周|星期|礼拜|days?|d(?![a-zA-Z])|天|日|hours?|hrs?|h(?![a-zA-Z])|小时|时|minutes?|mins?|m(?![a-zA-Z])|分钟|分)\s*(半)?/gi

const RELATIVE_AFTER_RE =
  /((?:(?:\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3}|半)\s*(?:个半|个)?\s*(?:weeks?|wks?|w(?![a-zA-Z])|周|星期|礼拜|days?|d(?![a-zA-Z])|天|日|hours?|hrs?|h(?![a-zA-Z])|小时|时|minutes?|mins?|m(?![a-zA-Z])|分钟|分)\s*(?:半)?\s*)+)(?:之|以)?后/i

function unitToMinutes(unitRaw: string): number {
  const u = unitRaw.toLowerCase()
  if (u === '周' || u === '星期' || u === '礼拜' || u.startsWith('week') || u.startsWith('wk') || u === 'w') {
    return 7 * 1440
  }
  if (u === '天' || u === '日' || u.startsWith('day') || u === 'd') {
    return 1440
  }
  if (u === '小时' || u === '时' || u.startsWith('hour') || u.startsWith('hr') || u === 'h') {
    return 60
  }
  return 1
}

/**
 * 解析「6天18h后 / 1周后 / 一星期后 / 半小时后 / 2周3天4小时后」等相对倒计时表达式。
 */
function parseRelativeAfter(input: string): { matchedText: string; totalMinutes: number; hasSubDay: boolean } | null {
  const m = RELATIVE_AFTER_RE.exec(input)
  if (!m) return null
  const body = m[1]
  let totalMinutes = 0
  let hasSubDay = false
  let segCount = 0
  UNIT_MINUTES_RE.lastIndex = 0
  let sm: RegExpExecArray | null
  while ((sm = UNIT_MINUTES_RE.exec(body)) !== null) {
    const baseNum = parseCnNumber(sm[1])
    if (!Number.isFinite(baseNum) || baseNum <= 0) continue
    const num = baseNum + (sm[2] === '个半' || sm[4] === '半' ? 0.5 : 0)
    const unitMin = unitToMinutes(sm[3])
    if (unitMin < 1440) hasSubDay = true
    totalMinutes += num * unitMin
    segCount += 1
  }
  if (segCount === 0 || totalMinutes <= 0) return null
  return {
    matchedText: m[0],
    totalMinutes,
    hasSubDay
  }
}

function resolveExplicitDate(yearRaw: number | null, month: number, day: number, todayWorkDate: string): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const baseYear = yearRaw ?? dayjs(todayWorkDate).year()
  const iso = `${baseYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  let d = dayjs(iso)
  if (!d.isValid() || d.month() + 1 !== month || d.date() !== day) return null
  // 未指定年份且日期已早于当前逻辑日时自动顺延至下一年（如 12/28 输入 1月5日 -> 次年 1/5）
  if (yearRaw === null && d.format('YYYY-MM-DD') < todayWorkDate) {
    const nextYearIso = `${baseYear + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const nextD = dayjs(nextYearIso)
    if (nextD.isValid() && nextD.month() + 1 === month && nextD.date() === day) {
      d = nextD
    }
  }
  return d.format('YYYY-MM-DD')
}

export function extractFirstUrl(text: string): string | null {
  // 只匹配合法 ASCII URL 字符，避免把紧随其后的中文标点或正文吞进链接
  const match = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i.exec(text)
  if (!match) return null
  return match[0].replace(/[),.;!?]+$/, '')
}

function applyMeridiem(hour: number, meridiem: string | undefined, hintEvening: boolean): number {
  if (hour >= 24 && hour <= 27) return hour - 24
  if (meridiem === '下午' || meridiem === '傍晚') {
    return hour >= 1 && hour <= 11 ? hour + 12 : hour
  }
  if (meridiem === '中午') {
    return hour >= 1 && hour <= 5 ? hour + 12 : hour
  }
  if (meridiem === '凌晨') {
    return hour === 12 ? 0 : hour
  }
  if (
    meridiem === '晚上' ||
    meridiem === '夜里' ||
    meridiem === '半夜' ||
    (!meridiem && hintEvening)
  ) {
    if (hour === 12) return 0
    // 熬夜场景下晚间 1–4 点按凌晨 01:00–04:00 理解，5–11 点按 17:00–23:00 理解
    if (hour >= 1 && hour <= 4) return hour
    if (hour >= 5 && hour <= 11) return hour + 12
  }
  return hour
}

function normalizeClock(rawHour: number, rawMin: number): { hhmm: string; overflowed: boolean } | null {
  if (rawMin < 0 || rawMin > 59) return null
  if (rawHour >= 24 && rawHour <= 27) {
    const h = rawHour - 24
    return { hhmm: `${String(h).padStart(2, '0')}:${String(rawMin).padStart(2, '0')}`, overflowed: true }
  }
  if (rawHour < 0 || rawHour > 23) return null
  return { hhmm: `${String(rawHour).padStart(2, '0')}:${String(rawMin).padStart(2, '0')}`, overflowed: false }
}

function parseMinuteSuffix(suffix: string | undefined): number {
  if (!suffix) return 0
  if (suffix === '半') return 30
  return Number(suffix.replace('分', ''))
}

function weekdayToNumber(ch: string): number {
  const map: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 }
  return map[ch] ?? 0
}

function cleanTitle(input: string, fallback: string): string {
  const cleaned = input
    .replace(/\s+/g, ' ')
    .replace(/^[\s,，·:：\-~～]+|[\s,，·:：\-~～]+$/g, '')
    .trim()
  return cleaned || fallback
}

/**
 * 解析快录输入为结构化计划或拾光闪念。
 * 优先处理中文重复词、时间段、熬夜 24–27 点与相对日期，其余情况回退 chrono-node。
 */
export function parseCaptureInput(
  raw: string,
  now: Date = new Date(),
  boundaryHour = 4,
  defaultWorkDate?: string
): ParsedCapture {
  const trimmed = raw.trim()
  const todayWorkDate = getWorkDate(now, boundaryHour)
  const baseWorkDate =
    defaultWorkDate && /^\d{4}-\d{2}-\d{2}$/.test(defaultWorkDate) ? defaultWorkDate : todayWorkDate
  const url = extractFirstUrl(trimmed)

  if (!trimmed) {
    return {
      suggestedMode: 'spark',
      title: '',
      kind: 'anytime',
      workDate: baseWorkDate,
      startTime: null,
      endTime: null,
      repeatRule: 'none',
      urgent: false,
      url: null,
      isPastTime: false,
      previewLabel: '拾光闪念'
    }
  }

  let working = trimmed
  let workDate = baseWorkDate
  let kind: TaskKind = 'anytime'
  let startTime: string | null = null
  let endTime: string | null = null
  let repeatRule: TaskRepeatRule = 'none'
  let urgent = false
  let matchedDate = false
  let matchedDateOffset = 0
  let matchedTime = false
  let hintEvening = false

  // 0. 紧急标记（支持 [紧急] / 【紧急】 / 句首「紧急 」或「紧急:」 / 独立词「紧急」 / !! / ！！）
  const urgentPatterns = [
    /\[紧急\]|【紧急】/g,
    /^紧急(?:\s+|[:：])/,
    /(?:^|\s)紧急(?=\s|$)/g,
    /!{2,}|！{2,}/g
  ]
  for (const re of urgentPatterns) {
    if (re.test(working)) {
      urgent = true
      working = working.replace(re, ' ')
    }
  }

  // 1. 重复规则（长词与带星期优先，避免残留「一」或吞掉紧随的时段词）
  const repeatWeekdayMatch = /每(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/.exec(working)
  if (repeatWeekdayMatch) {
    repeatRule = 'weekly'
    const target = weekdayToNumber(repeatWeekdayMatch[1])
    const curDay = dayjs(baseWorkDate).day()
    const diff = (target - curDay + 7) % 7
    matchedDateOffset = diff
    workDate = shiftWorkDate(baseWorkDate, diff)
    matchedDate = true
    working = working.replace(repeatWeekdayMatch[0], ' ')
  } else if (/(?:每(?:个)?工作日|工作日)/.test(working)) {
    repeatRule = 'weekday'
    working = working.replace(/(?:每(?:个)?工作日|工作日)/, ' ')
  } else if (/每(?:天|日)(?=(?:早上|早晨|早|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜))/.test(working)) {
    repeatRule = 'daily'
    working = working.replace(/每(?:天|日)/, ' ')
  } else if (/(?:每晚(?:上)?|每夜)/.test(working)) {
    repeatRule = 'daily'
    hintEvening = true
    working = working.replace(/(?:每晚(?:上)?|每夜)/, ' ')
  } else if (/每早(?:上|晨)?/.test(working)) {
    repeatRule = 'daily'
    working = working.replace(/每早(?:上|晨)?/, ' ')
  } else if (/(?:每天|每日|天天|每一天)/.test(working)) {
    repeatRule = 'daily'
    working = working.replace(/(?:每天|每日|天天|每一天)/, ' ')
  } else if (/每(?:个)?(?:周|星期|礼拜)/.test(working)) {
    repeatRule = 'weekly'
    working = working.replace(/每(?:个)?(?:周|星期|礼拜)/, ' ')
  }

  // 1.5 复合相对倒计时（纯天/周按选中日期 baseWorkDate 偏移；含时/分按真实 now 计算）
  const relAfter = parseRelativeAfter(working)
  if (relAfter) {
    const roundedMin = Math.round(relAfter.totalMinutes)
    if (!relAfter.hasSubDay && roundedMin % 1440 === 0) {
      const deltaDays = roundedMin / 1440
      matchedDateOffset = deltaDays
      workDate = shiftWorkDate(baseWorkDate, deltaDays)
      matchedDate = true
    } else {
      const target = dayjs(now).add(roundedMin, 'minute')
      workDate = getWorkDate(target.toDate(), boundaryHour)
      matchedDateOffset = dayjs(workDate).diff(dayjs(baseWorkDate), 'day')
      kind = 'time'
      startTime = target.format('HH:mm')
      matchedDate = true
      matchedTime = true
    }
    working = working.replace(relAfter.matchedText, ' ')
  }

  // 2. 中文相对日期与显式日期（相对日期统一以 baseWorkDate 为基准；显式日期保持绝对日历语义）
  if (!matchedDate) {
    const relDatePatterns: [RegExp, (m: RegExpExecArray) => { offset?: number; workDate?: string; evening?: boolean }][] = [
      [/(?:前天晚上|前天晚|前天夜里|前天夜)/, () => ({ offset: -2, evening: true })],
      [/(?:前天早上|前天早晨|前天早|前天)/, () => ({ offset: -2 })],
      [/(?:昨天晚上|昨晚|昨夜里|昨夜)/, () => ({ offset: -1, evening: true })],
      [/(?:昨天早上|昨早上|昨天早晨|昨早|昨天|昨日)/, () => ({ offset: -1 })],
      [/(?:今天晚上|今晚上|今晚|今夜里|今夜|今半夜)/, () => ({ offset: 0, evening: true })],
      [/(?:今天早上|今早上|今天早晨|今早|今天|今日)/, () => ({ offset: 0 })],
      [/(?:明天晚上|明晚上|明晚|明夜里|明夜|明半夜)/, () => ({ offset: 1, evening: true })],
      [/(?:明天早上|明早上|明天早晨|明早|明天|明日)/, () => ({ offset: 1 })],
      [/(?:大后天晚上|大后天晚|大后天夜里|大后天夜)/, () => ({ offset: 3, evening: true })],
      [/(?:大后天早上|大后天早晨|大后天早|大后天)/, () => ({ offset: 3 })],
      [/(?:后天晚上|后天晚|后天夜里|后天夜)/, () => ({ offset: 2, evening: true })],
      [/(?:后天早上|后天早晨|后天早|后天)/, () => ({ offset: 2 })],
      [/(下下|下|本|这)?(?:周|星期|礼拜)([一二三四五六日天])/, (m) => {
        const target = weekdayToNumber(m[2])
        const curDay = dayjs(baseWorkDate).day()
        let diff = (target - curDay + 7) % 7
        if (m[1] === '下' || m[1] === '下下') {
          const mondayDelta = 8 - (curDay === 0 ? 7 : curDay)
          const targetMonIdx = target === 0 ? 6 : target - 1
          diff = mondayDelta + targetMonIdx + (m[1] === '下下' ? 7 : 0)
        }
        return { offset: diff }
      }],
      [/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日号]?/, (m) => {
        const resolved = resolveExplicitDate(Number(m[1]), Number(m[2]), Number(m[3]), todayWorkDate)
        return resolved ? { workDate: resolved } : {}
      }],
      [/(\d{1,2})月(\d{1,2})[日号]/, (m) => {
        const resolved = resolveExplicitDate(null, Number(m[1]), Number(m[2]), todayWorkDate)
        return resolved ? { workDate: resolved } : {}
      }],
      [/(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d])/, (m) => {
        const resolved = resolveExplicitDate(null, Number(m[1]), Number(m[2]), todayWorkDate)
        return resolved ? { workDate: resolved } : {}
      }]
    ]
    for (const [re, resolver] of relDatePatterns) {
      const m = re.exec(working)
      if (m) {
        const res = resolver(m)
        if (res.workDate) {
          workDate = res.workDate
          matchedDateOffset = dayjs(workDate).diff(dayjs(baseWorkDate), 'day')
          matchedDate = true
          working = working.replace(m[0], ' ')
          break
        }
        if (typeof res.offset === 'number') {
          matchedDateOffset = res.offset
          workDate = shiftWorkDate(baseWorkDate, res.offset)
          matchedDate = true
          if (res.evening) hintEvening = true
          working = working.replace(m[0], ' ')
          break
        }
      }
    }
  }

  // 3. HH:mm-HH:mm 时间段
  const clockRangeRe = /(\d{1,2}):(\d{2})\s*[-~～到至]\s*(\d{1,2}):(\d{2})/
  const clockRangeMatch = clockRangeRe.exec(working)
  if (clockRangeMatch) {
    const s = normalizeClock(Number(clockRangeMatch[1]), Number(clockRangeMatch[2]))
    const e = normalizeClock(Number(clockRangeMatch[3]), Number(clockRangeMatch[4]))
    if (s && e) {
      kind = 'range'
      startTime = s.hhmm
      endTime = e.hhmm
      matchedTime = true
      working = working.replace(clockRangeMatch[0], ' ')
    }
  }

  // 4. 中文「X点到Y点」时间段
  if (!matchedTime) {
    const cnRangeRe =
      /(早上|早晨|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*点(半|\d{1,2}分?)?\s*(?:到|-|~|～|至)\s*(早上|早晨|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*点(半|\d{1,2}分?)?/
    const m = cnRangeRe.exec(working)
    if (m) {
      const h1 = applyMeridiem(parseCnNumber(m[2]), m[1], hintEvening)
      const h2 = applyMeridiem(parseCnNumber(m[5]), m[4] ?? m[1], hintEvening)
      const s = normalizeClock(h1, parseMinuteSuffix(m[3]))
      const e = normalizeClock(h2, parseMinuteSuffix(m[6]))
      if (s && e) {
        kind = 'range'
        startTime = s.hhmm
        endTime = e.hhmm
        matchedTime = true
        if (m[1] === '凌晨' && matchedDateOffset > 0 && h1 < boundaryHour) {
          workDate = shiftWorkDate(workDate, -1)
        }
        working = working.replace(m[0], ' ')
      }
    }
  }

  // 5. 单个 HH:mm（支持可选前导时段词及 24:00–27:59 熬夜记法）
  if (!matchedTime) {
    const singleClockRe = /(早上|早晨|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜)?\s*(\d{1,2}):(\d{2})/
    const m = singleClockRe.exec(working)
    if (m) {
      const meridiem = m[1]
      const rawH = Number(m[2])
      const rawM = Number(m[3])
      const adjustedH = rawH >= 24 ? rawH : applyMeridiem(rawH, meridiem, hintEvening && rawH <= 12)
      const normalized = normalizeClock(adjustedH, rawM)
      if (normalized) {
        kind = 'time'
        startTime = normalized.hhmm
        matchedTime = true
        if (meridiem === '凌晨' && matchedDateOffset > 0 && Number(normalized.hhmm.slice(0, 2)) < boundaryHour) {
          workDate = shiftWorkDate(workDate, -1)
        }
        working = working.replace(m[0], ' ')
      }
    }
  }

  // 6. 单个中文「X点(半/YY分)」
  if (!matchedTime) {
    const cnTimeRe =
      /(早上|早晨|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*点(半|\d{1,2}分?)?/
    const m = cnTimeRe.exec(working)
    if (m) {
      const meridiem = m[1]
      const h = applyMeridiem(parseCnNumber(m[2]), meridiem, hintEvening)
      const normalized = normalizeClock(h, parseMinuteSuffix(m[3]))
      if (normalized) {
        kind = 'time'
        startTime = normalized.hhmm
        matchedTime = true
        if (meridiem === '凌晨' && matchedDateOffset > 0 && h < boundaryHour) {
          workDate = shiftWorkDate(workDate, -1)
        }
        working = working.replace(m[0], ' ')
      }
    }
  }

  // 7. 兜底：仅在未匹配日期/时间且非重复任务时调用 chrono-node，防止「每天背10个单词」被误解析
  if (!matchedDate && !matchedTime && repeatRule === 'none') {
    const chronoBaseDate =
      baseWorkDate !== todayWorkDate
        ? dayjs(baseWorkDate).hour(now.getHours()).minute(now.getMinutes()).second(0).millisecond(0).toDate()
        : now
    const zhResults = chrono.zh.parse(working, chronoBaseDate)
    const fallbackResults = zhResults.length > 0 ? zhResults : chrono.en.parse(working, chronoBaseDate)
    if (fallbackResults.length > 0) {
      const first = fallbackResults[0]
      const dt = dayjs(first.start.date())
      workDate = getWorkDate(dt.toDate(), boundaryHour)
      matchedDate = true
      if (first.start.isCertain('hour')) {
        kind = 'time'
        startTime = dt.format('HH:mm')
        matchedTime = true
      }
      if (first.end && first.end.isCertain('hour')) {
        kind = 'range'
        endTime = dayjs(first.end.date()).format('HH:mm')
      }
      working = working.replace(first.text, ' ')
    }
  }

  // 仅在解析到具体钟点时清理残留时段词，保留「每天晚上看书」等全天任务完整语义
  if (matchedTime) {
    working = working.replace(/(?:早上|早晨|上午|中午|下午|晚上|傍晚|凌晨|夜里|半夜)/g, ' ')
  }

  const hasTaskSignal = matchedDate || matchedTime || repeatRule !== 'none' || urgent
  const suggestedMode: 'task' | 'spark' = hasTaskSignal ? 'task' : 'spark'
  const title = cleanTitle(working, trimmed)

  if (suggestedMode === 'spark') {
    return {
      suggestedMode,
      title: trimmed,
      kind: 'anytime',
      workDate: baseWorkDate,
      startTime: null,
      endTime: null,
      repeatRule: 'none',
      urgent: false,
      url,
      isPastTime: false,
      previewLabel: '拾光闪念'
    }
  }

  let isPastTime = false
  if (kind !== 'anytime' && startTime) {
    const tm = /^(\d{2}):(\d{2})$/.exec(startTime)
    if (tm) {
      const hour = Number(tm[1])
      const minute = Number(tm[2])
      let base = dayjs(workDate)
      if (hour < boundaryHour) base = base.add(1, 'day')
      const candidateTriggerMs = base.hour(hour).minute(minute).second(0).millisecond(0).valueOf()
      const nowMinuteMs = Math.floor(now.getTime() / 60_000) * 60_000
      if (candidateTriggerMs < nowMinuteMs) {
        if (!matchedDate && baseWorkDate === todayWorkDate) {
          // 没写日期且未选中其他日期、时间已过：自动顺延到明天（工作日重复跳过周末）
          workDate =
            repeatRule === 'weekday'
              ? (getNextRepeatWorkDate(workDate, 'weekday') ?? shiftWorkDate(workDate, 1))
              : shiftWorkDate(workDate, 1)
        } else {
          // 显式写了日期，或在日历中主动选中了过去/其他日期：保留目标日期并标注已过点不再提醒
          isPastTime = true
        }
      }
    }
  }

  const parts = [formatShortWorkDate(workDate, todayWorkDate)]
  if (kind === 'anytime') {
    parts.push('全天')
  } else {
    parts.push(formatTaskTimeLabel(kind, startTime, endTime, boundaryHour))
  }
  if (repeatRule !== 'none') parts.push(REPEAT_LABEL[repeatRule])

  return {
    suggestedMode,
    title,
    kind,
    workDate,
    startTime,
    endTime,
    repeatRule,
    urgent,
    url,
    isPastTime,
    previewLabel: isPastTime
      ? `${parts.join(' · ')} · 已过点 · 不再提醒`
      : `${parts.join(' · ')} · 计划`
  }
}
