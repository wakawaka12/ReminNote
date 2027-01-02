import { describe, expect, it } from 'vitest'
import {
  formatRelativeSparkTime,
  formatTaskTimeLabel,
  getMonthCalendarDates,
  getWeekDates,
  getWorkDate,
  shiftYearMonth
} from '../date'
import { parseCaptureInput } from '../nlp'

describe('date & workDate boundary', () => {
  it('凌晨 03:59 仍归属前一天，04:00 切换为当天', () => {
    const beforeBoundary = new Date('2026-12-27T03:59:00')
    const atBoundary = new Date('2026-12-27T04:00:00')
    expect(getWorkDate(beforeBoundary, 4)).toBe('2026-12-26')
    expect(getWorkDate(atBoundary, 4)).toBe('2026-12-27')
  })

  it('熬夜时段显示 24+ 小时标注', () => {
    expect(formatTaskTimeLabel('time', '01:00', null, 4)).toBe('01:00 (25:00)')
    expect(formatTaskTimeLabel('anytime', null, null, 4)).toBe('全天')
    expect(formatTaskTimeLabel('range', '14:00', '16:00', 4)).toBe('14:00–16:00')
  })

  it('相对重温文案覆盖刚刚、今天、昨天、3 天前', () => {
    const now = new Date('2026-12-27T15:30:00')
    expect(formatRelativeSparkTime(now.getTime() - 20_000, now)).toBe('刚刚')
    expect(formatRelativeSparkTime(new Date('2026-12-27T10:15:00').getTime(), now)).toBe('今天 10:15')
    expect(formatRelativeSparkTime(new Date('2026-12-26T22:00:00').getTime(), now)).toBe('昨天 22:00')
    expect(formatRelativeSparkTime(new Date('2026-12-24T12:00:00').getTime(), now)).toBe('3 天前你想到过…')
  })
})

describe('parseCaptureInput', () => {
  const baseNow = new Date('2026-12-27T14:00:00')

  it('解析今晚 25:00 为逻辑当天 01:00 计划', () => {
    const res = parseCaptureInput('今晚 25:00 看胆大党', baseNow, 4)
    expect(res.suggestedMode).toBe('task')
    expect(res.workDate).toBe('2026-12-27')
    expect(res.kind).toBe('time')
    expect(res.startTime).toBe('01:00')
    expect(res.title).toBe('看胆大党')
  })

  it('正确解析复合晚间词与熬夜 1-4 点、12 点', () => {
    const r1 = parseCaptureInput('今晚上 1点 看胆大党', baseNow, 4)
    expect(r1.workDate).toBe('2026-12-27')
    expect(r1.startTime).toBe('01:00')
    expect(r1.title).toBe('看胆大党')
    expect(r1.previewLabel).toBe('今天 · 01:00 (25:00) · 计划')

    const r2 = parseCaptureInput('今晚 8点 健身', baseNow, 4)
    expect(r2.startTime).toBe('20:00')
    expect(r2.title).toBe('健身')

    const r3 = parseCaptureInput('今晚 12点 抢票', baseNow, 4)
    expect(r3.startTime).toBe('00:00')
    expect(r3.title).toBe('抢票')

    const r4 = parseCaptureInput('明天下午 3:00 开会', baseNow, 4)
    expect(r4.workDate).toBe('2026-12-28')
    expect(r4.startTime).toBe('15:00')
    expect(r4.title).toBe('开会')

    const r5 = parseCaptureInput('明天凌晨 1点 看番', baseNow, 4)
    expect(r5.workDate).toBe('2026-12-27')
    expect(r5.startTime).toBe('01:00')
    expect(r5.title).toBe('看番')

    const r6 = parseCaptureInput('明晚上 2点 补觉', baseNow, 4)
    expect(r6.workDate).toBe('2026-12-28')
    expect(r6.startTime).toBe('02:00')
    expect(r6.title).toBe('补觉')
  })

  it('解析明天 14:00-16:00 时间段', () => {
    const res = parseCaptureInput('明天 14:00-16:00 写架构文档', baseNow, 4)
    expect(res.suggestedMode).toBe('task')
    expect(res.workDate).toBe('2026-12-28')
    expect(res.kind).toBe('range')
    expect(res.startTime).toBe('14:00')
    expect(res.endTime).toBe('16:00')
    expect(res.title).toBe('写架构文档')
  })

  it('解析每天与工作日重复规则', () => {
    const daily = parseCaptureInput('每天 09:00 喝水', baseNow, 4)
    expect(daily.repeatRule).toBe('daily')
    expect(daily.workDate).toBe('2026-12-28')
    expect(daily.startTime).toBe('09:00')
    expect(daily.isPastTime).toBe(false)
    expect(daily.title).toBe('喝水')

    const weekday = parseCaptureInput('工作日 18:30 汇报', baseNow, 4)
    expect(weekday.repeatRule).toBe('weekday')
    expect(weekday.workDate).toBe('2026-12-27')
    expect(weekday.startTime).toBe('18:30')
    expect(weekday.title).toBe('汇报')
  })

  it('方案 A：未写日期且时间已过自动顺延，显式写今天则保留并标注不再提醒', () => {
    const lateSunday = new Date('2026-12-27T23:14:00')
    const r1 = parseCaptureInput('09:00 喝水', lateSunday, 4)
    expect(r1.workDate).toBe('2026-12-28')
    expect(r1.isPastTime).toBe(false)
    expect(r1.previewLabel).toBe('明天 · 09:00 · 计划')

    const r2 = parseCaptureInput('上午 9点 开会', lateSunday, 4)
    expect(r2.workDate).toBe('2026-12-28')
    expect(r2.startTime).toBe('09:00')
    expect(r2.isPastTime).toBe(false)

    const lateFriday = new Date('2026-12-25T23:14:00')
    const r3 = parseCaptureInput('工作日 09:00 晨会', lateFriday, 4)
    expect(r3.workDate).toBe('2026-12-28')
    expect(r3.isPastTime).toBe(false)

    const r4 = parseCaptureInput('今天 14:00 补记会议', lateSunday, 4)
    expect(r4.workDate).toBe('2026-12-27')
    expect(r4.startTime).toBe('14:00')
    expect(r4.isPastTime).toBe(true)
    expect(r4.previewLabel).toBe('今天 · 14:00 · 已过点 · 不再提醒')

    const r5 = parseCaptureInput('今晚上 1点 看胆大党', lateSunday, 4)
    expect(r5.workDate).toBe('2026-12-27')
    expect(r5.startTime).toBe('01:00')
    expect(r5.isPastTime).toBe(false)
    expect(r5.previewLabel).toBe('今天 · 01:00 (25:00) · 计划')
  })

  it('纯想法含 URL 识别为 spark 并提取链接', () => {
    const res = parseCaptureInput('看看这个开源工具 https://github.com/Predidit/Kazumi，挺不错', baseNow, 4)
    expect(res.suggestedMode).toBe('spark')
    expect(res.url).toBe('https://github.com/Predidit/Kazumi')
    expect(res.previewLabel).toBe('拾光闪念')
  })

  it('支持复合相对倒计时与 1 星期+ / 跨年日期识别', () => {
    const mondayNight = new Date('2026-12-28T22:56:00')

    const quota = parseCaptureInput('6天18h后反重力额度重置', mondayNight, 4)
    expect(quota.suggestedMode).toBe('task')
    expect(quota.workDate).toBe('2027-01-04')
    expect(quota.kind).toBe('time')
    expect(quota.startTime).toBe('16:56')
    expect(quota.title).toBe('反重力额度重置')
    expect(quota.isPastTime).toBe(false)
    expect(quota.previewLabel).toBe('1月4日 · 16:56 · 计划')

    const oneWeek = parseCaptureInput('1周后交作业', mondayNight, 4)
    expect(oneWeek.workDate).toBe('2027-01-04')
    expect(oneWeek.kind).toBe('anytime')
    expect(oneWeek.title).toBe('交作业')

    const oneWeekClock = parseCaptureInput('一星期后 10:00 复查', mondayNight, 4)
    expect(oneWeekClock.workDate).toBe('2027-01-04')
    expect(oneWeekClock.kind).toBe('time')
    expect(oneWeekClock.startTime).toBe('10:00')
    expect(oneWeekClock.title).toBe('复查')

    const twoWeeks = parseCaptureInput('两周后发版', mondayNight, 4)
    expect(twoWeeks.workDate).toBe('2027-01-11')
    expect(twoWeeks.title).toBe('发版')

    const combo = parseCaptureInput('1周2天3小时后提醒', mondayNight, 4)
    expect(combo.workDate).toBe('2027-01-06')
    expect(combo.startTime).toBe('01:56')
    expect(combo.title).toBe('提醒')

    const halfHour = parseCaptureInput('半小时后开会', mondayNight, 4)
    expect(halfHour.workDate).toBe('2026-12-28')
    expect(halfHour.startTime).toBe('23:26')
    expect(halfHour.title).toBe('开会')

    const fortyFive = parseCaptureInput('45分钟后喝水', mondayNight, 4)
    expect(fortyFive.workDate).toBe('2026-12-28')
    expect(fortyFive.startTime).toBe('23:41')
    expect(fortyFive.title).toBe('喝水')

    const crossMidnight = parseCaptureInput('2小时后关电脑', mondayNight, 4)
    expect(crossMidnight.workDate).toBe('2026-12-28')
    expect(crossMidnight.startTime).toBe('00:56')
    expect(crossMidnight.title).toBe('关电脑')

    const threeDaysLater = parseCaptureInput('大后天晚上8点 聚餐', mondayNight, 4)
    expect(threeDaysLater.workDate).toBe('2026-12-31')
    expect(threeDaysLater.startTime).toBe('20:00')
    expect(threeDaysLater.title).toBe('聚餐')

    const twoWeeksWed = parseCaptureInput('下下周三 14:00 评审', mondayNight, 4)
    expect(twoWeeksWed.workDate).toBe('2027-01-13')
    expect(twoWeeksWed.startTime).toBe('14:00')
    expect(twoWeeksWed.title).toBe('评审')

    const crossYear = parseCaptureInput('1月5日 14:00 复查', mondayNight, 4)
    expect(crossYear.workDate).toBe('2027-01-05')
    expect(crossYear.startTime).toBe('14:00')
    expect(crossYear.title).toBe('复查')

    const explicitIso = parseCaptureInput('2027-01-12 09:30 提交', mondayNight, 4)
    expect(explicitIso.workDate).toBe('2027-01-12')
    expect(explicitIso.startTime).toBe('09:30')
    expect(explicitIso.title).toBe('提交')

    // 负向保护：不误吞英文词后缀
    expect(parseCaptureInput('看看 3max 教程', mondayNight, 4).suggestedMode).toBe('spark')
    expect(parseCaptureInput('github后记', mondayNight, 4).suggestedMode).toBe('spark')
  })

  it('支持按当前选中日期 defaultWorkDate 解析与 getWeekDates 周一至周日', () => {
    const mondayNight = new Date('2026-12-28T22:56:00')

    // 选中未来日期且文内未写日期 -> 归属选中日期，不顺延
    const futureTimed = parseCaptureInput('14:00 写复盘', mondayNight, 4, '2027-01-04')
    expect(futureTimed.suggestedMode).toBe('task')
    expect(futureTimed.workDate).toBe('2027-01-04')
    expect(futureTimed.startTime).toBe('14:00')
    expect(futureTimed.isPastTime).toBe(false)

    const futureNoTime = parseCaptureInput('整理笔记', mondayNight, 4, '2027-01-04')
    expect(futureNoTime.workDate).toBe('2027-01-04')
    expect(futureNoTime.suggestedMode).toBe('spark')

    // 选中过去日期且输入时刻 -> 保留过去日期并标已过点
    const pastEntry = parseCaptureInput('14:00 补记会议', mondayNight, 4, '2026-12-25')
    expect(pastEntry.workDate).toBe('2026-12-25')
    expect(pastEntry.startTime).toBe('14:00')
    expect(pastEntry.isPastTime).toBe(true)

    // 选中未来日期时，相对词「明天」以选中日期 defaultWorkDate 为基准；含时分倒计时仍以真实 now 为基准
    const explicitTomorrow = parseCaptureInput('明天 10:00 开会', mondayNight, 4, '2027-01-04')
    expect(explicitTomorrow.workDate).toBe('2027-01-05')
    expect(explicitTomorrow.startTime).toBe('10:00')

    const jan7Tomorrow = parseCaptureInput('明天干嘛', new Date('2027-01-02T13:15:00'), 4, '2027-01-07')
    expect(jan7Tomorrow.workDate).toBe('2027-01-08')
    expect(jan7Tomorrow.kind).toBe('anytime')
    expect(jan7Tomorrow.title).toBe('干嘛')

    const jan7DayAfter = parseCaptureInput('后天交材料', new Date('2027-01-02T13:15:00'), 4, '2027-01-07')
    expect(jan7DayAfter.workDate).toBe('2027-01-09')
    expect(jan7DayAfter.title).toBe('交材料')

    const jan7TwoDays = parseCaptureInput('2天后复查', new Date('2027-01-02T13:15:00'), 4, '2027-01-07')
    expect(jan7TwoDays.workDate).toBe('2027-01-09')
    expect(jan7TwoDays.title).toBe('复查')

    const explicitJan5 = parseCaptureInput('1月5日 10:00 交表', new Date('2027-01-02T13:15:00'), 4, '2027-01-07')
    expect(explicitJan5.workDate).toBe('2027-01-05')
    expect(explicitJan5.startTime).toBe('10:00')

    const explicitRel = parseCaptureInput('6天18h后重置', mondayNight, 4, '2026-12-25')
    expect(explicitRel.workDate).toBe('2027-01-04')
    expect(explicitRel.startTime).toBe('16:56')

    // 重复词灵敏度增强：每天/每晚/每早/每天下午/每周一/每个工作日
    const dailyWhat = parseCaptureInput('每天干嘛', new Date('2027-01-02T13:15:00'), 4, '2027-01-07')
    expect(dailyWhat.suggestedMode).toBe('task')
    expect(dailyWhat.repeatRule).toBe('daily')
    expect(dailyWhat.workDate).toBe('2027-01-07')
    expect(dailyWhat.title).toBe('干嘛')

    const dailyWords = parseCaptureInput('每天背10个单词', new Date('2027-01-02T13:15:00'), 4)
    expect(dailyWords.repeatRule).toBe('daily')
    expect(dailyWords.kind).toBe('anytime')
    expect(dailyWords.title).toBe('背10个单词')

    const everyNight = parseCaptureInput('每晚 8点 读书', new Date('2027-01-02T13:15:00'), 4)
    expect(everyNight.repeatRule).toBe('daily')
    expect(everyNight.startTime).toBe('20:00')
    expect(everyNight.title).toBe('读书')

    const everyMorning = parseCaptureInput('每早 7:30 吃钙片', new Date('2027-01-02T13:15:00'), 4)
    expect(everyMorning.repeatRule).toBe('daily')
    expect(everyMorning.startTime).toBe('07:30')
    expect(everyMorning.title).toBe('吃钙片')

    const dailyPm = parseCaptureInput('每天下午 3点 喝水', new Date('2027-01-02T13:15:00'), 4)
    expect(dailyPm.repeatRule).toBe('daily')
    expect(dailyPm.startTime).toBe('15:00')
    expect(dailyPm.title).toBe('喝水')

    const dailyEveningAnytime = parseCaptureInput('每天晚上看书', new Date('2027-01-02T13:15:00'), 4)
    expect(dailyEveningAnytime.repeatRule).toBe('daily')
    expect(dailyEveningAnytime.kind).toBe('anytime')
    expect(dailyEveningAnytime.title).toBe('晚上看书')

    const weeklyMon = parseCaptureInput('每周一 10:00 开会', new Date('2027-01-02T13:15:00'), 4)
    expect(weeklyMon.repeatRule).toBe('weekly')
    expect(weeklyMon.startTime).toBe('10:00')
    expect(weeklyMon.title).toBe('开会')

    const everyWeekday = parseCaptureInput('每个工作日 打卡', new Date('2027-01-02T13:15:00'), 4)
    expect(everyWeekday.repeatRule).toBe('weekday')
    expect(everyWeekday.title).toBe('打卡')

    // getWeekDates 固定返回周一至周日
    expect(getWeekDates('2026-12-27')).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27'
    ])
    expect(getWeekDates('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03'
    ])

    // getMonthCalendarDates 固定返回 42 天（6×7，周一开头），shiftYearMonth 跨年切换准确
    const decGrid = getMonthCalendarDates('2026-12')
    expect(decGrid).toHaveLength(42)
    expect(decGrid[0]).toBe('2026-11-30')
    expect(decGrid).toContain('2026-12-01')
    expect(decGrid).toContain('2026-12-31')
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftYearMonth('2027-01', -1)).toBe('2026-12')
  })

  it('支持识别紧急提醒标记并保持标题干净', () => {
    const mondayNight = new Date('2026-12-28T22:00:00')

    const prefix = parseCaptureInput('紧急 明天 14:00 交报告', mondayNight, 4)
    expect(prefix.urgent).toBe(true)
    expect(prefix.suggestedMode).toBe('task')
    expect(prefix.workDate).toBe('2026-12-29')
    expect(prefix.startTime).toBe('14:00')
    expect(prefix.title).toBe('交报告')

    const bracket = parseCaptureInput('[紧急] 10分钟后 关火', mondayNight, 4)
    expect(bracket.urgent).toBe(true)
    expect(bracket.suggestedMode).toBe('task')
    expect(bracket.startTime).toBe('22:10')
    expect(bracket.title).toBe('关火')

    const bang = parseCaptureInput('今晚 23:00 抢票!!', mondayNight, 4)
    expect(bang.urgent).toBe(true)
    expect(bang.startTime).toBe('23:00')
    expect(bang.title).toBe('抢票')

    const normal = parseCaptureInput('明天 14:00 开会', mondayNight, 4)
    expect(normal.urgent).toBe(false)
  })
})
