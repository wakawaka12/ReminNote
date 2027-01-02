import { describe, expect, it } from 'vitest'
import { parseWinForegroundLine } from '../winWatcher'

describe('main/winWatcher', () => {
  it('正确识别全屏状态码（2/3/4）与普通桌面（5）', () => {
    for (const code of [2, 3, 4]) {
      const sample = parseWinForegroundLine(
        JSON.stringify({ stateCode: code, pid: 1234, processName: 'Game', title: 'Full' }),
        9999
      )
      expect(sample).toEqual({
        stateCode: code,
        isFullscreen: true,
        pid: 1234,
        processName: 'Game',
        title: 'Full'
      })
    }

    const normal = parseWinForegroundLine(
      JSON.stringify({ stateCode: 5, pid: 5678, processName: 'Code', title: 'index.ts' }),
      9999
    )
    expect(normal?.isFullscreen).toBe(false)
    expect(normal?.processName).toBe('Code')
  })

  it('过滤自身 PID，防止点开菜单打断陪看态', () => {
    const selfSample = parseWinForegroundLine(
      JSON.stringify({ stateCode: 5, pid: 9999, processName: 'ReminNote', title: 'Menu' }),
      9999
    )
    expect(selfSample).toBeNull()
  })

  it('非法或截断 JSON 安全返回 null', () => {
    expect(parseWinForegroundLine('{broken json', 9999)).toBeNull()
    expect(parseWinForegroundLine('', 9999)).toBeNull()
  })
})
