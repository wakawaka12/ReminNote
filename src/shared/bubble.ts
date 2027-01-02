import type { BubbleDock } from './types'

export const BUBBLE_WIN_SIZE = 96
export const BUBBLE_ORB_SIZE = 56
export const BUBBLE_ORB_PAD = (BUBBLE_WIN_SIZE - BUBBLE_ORB_SIZE) / 2 // 20px 透明阴影边距

export type BubblePos = {
  x: number
  y: number
  dock: BubbleDock
}

export type WorkAreaRect = {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 自由拖拽期间补偿透明阴影边距，让可见圆球可严丝合缝贴到屏幕四边（无空气墙）。
 */
export function clampBubbleRect(
  x: number,
  y: number,
  width: number,
  height: number,
  workArea: WorkAreaRect,
  pad = BUBBLE_ORB_PAD
): { x: number; y: number } {
  const minX = workArea.x - pad
  const maxX = Math.max(minX, workArea.x + workArea.width - width + pad)
  const minY = workArea.y - pad
  const maxY = Math.max(minY, workArea.y + workArea.height - height + pad)
  return {
    x: Math.max(minX, Math.min(maxX, Math.round(x))),
    y: Math.max(minY, Math.min(maxY, Math.round(y)))
  }
}

export type DockCapabilities = {
  canDockLeft: boolean
  canDockRight: boolean
}

/**
 * 判断当前显示器在指定 Y 坐标处的左右边缘是否为真正的外侧物理边界（而非双屏拼接缝）。
 * 传入 display.bounds 而非 workArea，避免任务栏高度差导致误判。
 */
export function getOuterDockCapabilities(
  currentBounds: WorkAreaRect,
  allBounds: WorkAreaRect[],
  orbCenterY: number
): DockCapabilities {
  let hasLeftNeighbor = false
  let hasRightNeighbor = false
  for (const d of allBounds) {
    if (
      d.x === currentBounds.x &&
      d.y === currentBounds.y &&
      d.width === currentBounds.width &&
      d.height === currentBounds.height
    ) {
      continue
    }
    const coversY = orbCenterY >= d.y && orbCenterY <= d.y + d.height
    if (!coversY) continue
    if (Math.abs(d.x + d.width - currentBounds.x) <= 4) hasLeftNeighbor = true
    if (Math.abs(d.x - (currentBounds.x + currentBounds.width)) <= 4) hasRightNeighbor = true
  }
  return {
    canDockLeft: !hasLeftNeighbor,
    canDockRight: !hasRightNeighbor
  }
}

/**
 * 松手吸附规则（基于可见圆球边缘计算，且仅在真正外侧物理边缘半藏，不卡在双屏接缝）：
 * - 可见左边缘距工作区左侧 <= snapThreshold px 且左侧无相邻屏 -> 自动贴左边并进入左半藏
 * - 可见右边缘距工作区右侧 <= snapThreshold px 且右侧无相邻屏 -> 自动贴右边并进入右半藏
 * - 否则自由停靠在桌面任意位置（完整圆球）
 */
export function snapBubblePosition(
  x: number,
  y: number,
  width: number,
  height: number,
  workArea: WorkAreaRect,
  snapThreshold = 36,
  pad = BUBBLE_ORB_PAD,
  caps: DockCapabilities = { canDockLeft: true, canDockRight: true }
): BubblePos {
  const minY = workArea.y - pad
  const maxY = Math.max(minY, workArea.y + workArea.height - height + pad)
  const clampedY = Math.max(minY, Math.min(maxY, Math.round(y)))

  const orbLeft = x + pad
  const orbRight = x + width - pad
  const leftDist = orbLeft - workArea.x
  const rightDist = workArea.x + workArea.width - orbRight

  if (caps.canDockLeft && leftDist <= snapThreshold) {
    return { x: workArea.x - pad, y: clampedY, dock: 'left' }
  }
  if (caps.canDockRight && rightDist <= snapThreshold) {
    return { x: workArea.x + workArea.width - width + pad, y: clampedY, dock: 'right' }
  }
  const minX = workArea.x - pad
  const maxX = Math.max(minX, workArea.x + workArea.width - width + pad)
  return {
    x: Math.max(minX, Math.min(maxX, Math.round(x))),
    y: clampedY,
    dock: 'free'
  }
}
