import { describe, expect, it } from 'vitest'
import {
  BUBBLE_ORB_PAD,
  BUBBLE_WIN_SIZE,
  clampBubbleRect,
  getOuterDockCapabilities,
  snapBubblePosition
} from '../bubble'

const workArea = { x: 0, y: 0, width: 1920, height: 1040 }

describe('bubble free drag & edge snap (with 20px shadow pad)', () => {
  it('可见圆球贴近左边缘时自动吸附为 left，窗口 x=-20 消除空气墙', () => {
    // orbLeft = 10 + 20 = 30 <= 36
    expect(snapBubblePosition(10, 300, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)).toEqual({
      x: -BUBBLE_ORB_PAD,
      y: 300,
      dock: 'left'
    })
    expect(snapBubblePosition(-30, 300, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)).toEqual({
      x: -BUBBLE_ORB_PAD,
      y: 300,
      dock: 'left'
    })
  })

  it('可见圆球贴近右边缘时自动吸附为 right，窗口 x=1844 消除空气墙', () => {
    // orbRight = 1814 + 96 - 20 = 1890, rightDist = 30 <= 36
    expect(snapBubblePosition(1814, 420, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)).toEqual({
      x: 1920 - BUBBLE_WIN_SIZE + BUBBLE_ORB_PAD,
      y: 420,
      dock: 'right'
    })
  })

  it('停留在桌面中部时保持 free 自由浮球态', () => {
    expect(snapBubblePosition(640, 260, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)).toEqual({
      x: 640,
      y: 260,
      dock: 'free'
    })
  })

  it('上下左右四边均允许可见圆球严丝合缝贴到工作区边缘', () => {
    expect(snapBubblePosition(600, -50, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea).y).toBe(
      -BUBBLE_ORB_PAD
    )
    expect(snapBubblePosition(600, 1200, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea).y).toBe(
      1040 - BUBBLE_WIN_SIZE + BUBBLE_ORB_PAD
    )
    expect(clampBubbleRect(-60, 1200, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)).toEqual({
      x: -BUBBLE_ORB_PAD,
      y: 1040 - BUBBLE_WIN_SIZE + BUBBLE_ORB_PAD
    })
  })

  it('双屏拼接接缝处禁止半藏吸附，仅真正外侧边缘才吸附半藏', () => {
    const primary = { x: 0, y: 0, width: 2048, height: 1152 }
    const primaryWork = { x: 0, y: 0, width: 2048, height: 1104 }
    const leftMonitor = { x: -1152, y: -542, width: 1152, height: 2048 }
    const leftWork = { x: -1152, y: -542, width: 1152, height: 2000 }
    const all = [primary, leftMonitor]

    // 主屏左接缝：左侧有副屏 -> 禁止 left 吸附
    const primaryLeftCaps = getOuterDockCapabilities(primary, all, 300)
    expect(primaryLeftCaps).toEqual({ canDockLeft: false, canDockRight: true })
    expect(
      snapBubblePosition(-10, 252, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, primaryWork, 36, BUBBLE_ORB_PAD, primaryLeftCaps).dock
    ).toBe('free')
    // 主屏最右外缘 -> 允许 right 吸附
    expect(
      snapBubblePosition(1972, 252, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, primaryWork, 36, BUBBLE_ORB_PAD, primaryLeftCaps).dock
    ).toBe('right')

    // 副屏右接缝 y=300 与主屏重叠 -> 禁止 right 吸附
    const leftMidCaps = getOuterDockCapabilities(leftMonitor, all, 300)
    expect(leftMidCaps).toEqual({ canDockLeft: true, canDockRight: false })
    expect(
      snapBubblePosition(-76, 252, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, leftWork, 36, BUBBLE_ORB_PAD, leftMidCaps).dock
    ).toBe('free')
    // 副屏最左外缘 -> 允许 left 吸附
    expect(
      snapBubblePosition(-1168, 252, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, leftWork, 36, BUBBLE_ORB_PAD, leftMidCaps).dock
    ).toBe('left')

    // 副屏高出主屏顶部的区域 y=-300 -> 无右邻屏，允许 right 吸附
    const leftTopCaps = getOuterDockCapabilities(leftMonitor, all, -300)
    expect(leftTopCaps).toEqual({ canDockLeft: true, canDockRight: true })
    expect(
      snapBubblePosition(-76, -348, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, leftWork, 36, BUBBLE_ORB_PAD, leftTopCaps).dock
    ).toBe('right')
  })
})
