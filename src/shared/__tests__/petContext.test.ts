import { describe, expect, it } from 'vitest'
import { classifyForegroundContext } from '../petContext'

describe('shared/petContext', () => {
  it('全屏独占优先级最高', () => {
    expect(
      classifyForegroundContext({
        isFullscreen: true,
        processName: 'kazumi.exe',
        title: 'Kazumi',
        now: new Date('2026-12-29T02:00:00'),
        dayBoundaryHour: 4
      })
    ).toBe('fullscreen')
  })

  it('识别 MSIX Kazumi 窗口为安静陪看 anime 态', () => {
    expect(
      classifyForegroundContext({
        isFullscreen: false,
        processName: 'kazumi',
        title: '吹响吧！上低音号 - Kazumi',
        now: new Date('2026-12-29T21:00:00'),
        dayBoundaryHour: 4
      })
    ).toBe('anime')
  })

  it('熬夜时段返回 late_night，换日点后恢复正常分类', () => {
    expect(
      classifyForegroundContext({
        isFullscreen: false,
        processName: 'Code',
        title: 'index.ts',
        now: new Date('2026-12-29T02:15:00'),
        dayBoundaryHour: 4
      })
    ).toBe('late_night')

    expect(
      classifyForegroundContext({
        isFullscreen: false,
        processName: 'Code',
        title: 'index.ts',
        now: new Date('2026-12-29T10:00:00'),
        dayBoundaryHour: 4
      })
    ).toBe('coding')
  })

  it('识别中文 B 站与 YouTube 浏览器标签', () => {
    expect(
      classifyForegroundContext({
        isFullscreen: false,
        processName: 'msedge',
        title: '蓝色大肥鱼 - 哔哩哔哩_bilibili - Microsoft Edge',
        now: new Date('2026-12-29T18:30:00'),
        dayBoundaryHour: 4
      })
    ).toBe('video')
  })
})
