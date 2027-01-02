import {
  clampBubbleRect,
  type DockCapabilities,
  type WorkAreaRect
} from './bubble'
import type {
  BubbleDock,
  PetDialogueBucket,
  PetDialoguePack,
  PetFacing,
  PetPose,
  PetScale,
  PetSkinHitBox,
  PetSkinManifest,
  PetSpriteAsset
} from './types'

export const PET_PAD = 20
export const PET_WIN_SIZES: Record<PetScale, number> = {
  sm: 144,
  md: 168,
  lg: 192
}
export const PET_SPEECH_WIDTH = 272
export const PET_SPEECH_HEIGHT_COMPACT = 86
export const PET_SPEECH_HEIGHT_ACTION = 122
export const PET_MENU_WIDTH = 216
export const PET_MENU_HEIGHT = 340
export const TASKBAR_SNAP_DIST = 48
export const PET_PATROL_TICK_MS = 50
export const PET_PATROL_STEP_PX = 2
export const PET_HOVER_OPEN_DELAY_MS = 450

export const DEFAULT_PET_HIT_BOX: PetSkinHitBox = {
  x: 0.18,
  y: 0.1,
  w: 0.64,
  h: 0.86,
  headRatio: 0.44
}

export type PetSnapResult = {
  x: number
  y: number
  dock: BubbleDock
  onTaskbar: boolean
}

export type ResolvedPetAsset = {
  asset: PetSpriteAsset
  resolvedPose: PetPose
  mirrorX: boolean
  proceduralBounce: boolean
}

export function getPetWinSize(scale: PetScale): number {
  return PET_WIN_SIZES[scale] ?? PET_WIN_SIZES.md
}

/**
 * 桌宠松手吸附规则：
 * 1. 仅在真正外侧左右物理边缘（无相邻显示器的一侧）吸附并半藏探头，双屏接缝绝不误吸附；
 * 2. 未贴左右外边且距工作区底边 <= taskbarSnapDist px 时，自动落位到任务栏正上方（onTaskbar = true）；
 * 3. 其他高处位置尊重用户自由摆放（onTaskbar = false），不强行拉回任务栏。
 */
export function snapPetPosition(
  x: number,
  y: number,
  winSize: number,
  workArea: WorkAreaRect,
  caps: DockCapabilities = { canDockLeft: true, canDockRight: true },
  snapThreshold = 36,
  pad = PET_PAD,
  taskbarSnapDist = TASKBAR_SNAP_DIST
): PetSnapResult {
  const clamped = clampBubbleRect(x, y, winSize, winSize, workArea, pad)
  const visibleLeft = clamped.x + pad
  const visibleRight = clamped.x + winSize - pad
  const leftDist = visibleLeft - workArea.x
  const rightDist = workArea.x + workArea.width - visibleRight

  const taskbarY = workArea.y + workArea.height - winSize + pad - 2
  const nearBottom = taskbarY - clamped.y <= taskbarSnapDist

  if (caps.canDockLeft && leftDist <= snapThreshold) {
    return {
      x: workArea.x - pad,
      y: nearBottom ? Math.max(workArea.y - pad, taskbarY) : clamped.y,
      dock: 'left',
      onTaskbar: false
    }
  }
  if (caps.canDockRight && rightDist <= snapThreshold) {
    return {
      x: workArea.x + workArea.width - winSize + pad,
      y: nearBottom ? Math.max(workArea.y - pad, taskbarY) : clamped.y,
      dock: 'right',
      onTaskbar: false
    }
  }

  return {
    x: clamped.x,
    y: nearBottom ? Math.max(workArea.y - pad, taskbarY) : clamped.y,
    dock: 'free',
    onTaskbar: nearBottom
  }
}

/**
 * 任务栏底边轨单步巡逻：触碰当前屏工作区左右边界时自动折返。
 */
export function stepPetPatrol(
  x: number,
  facing: PetFacing,
  stepPx: number,
  winSize: number,
  workArea: WorkAreaRect,
  pad = PET_PAD
): { x: number; facing: PetFacing } {
  const minX = workArea.x - pad + 4
  const maxX = Math.max(minX, workArea.x + workArea.width - winSize + pad - 4)
  const dir = facing === 'right' ? 1 : -1
  let nextX = x + dir * stepPx
  let nextFacing: PetFacing = facing

  if (nextX >= maxX) {
    nextX = maxX
    nextFacing = 'left'
  } else if (nextX <= minX) {
    nextX = minX
    nextFacing = 'right'
  }
  return { x: Math.round(nextX), facing: nextFacing }
}

/**
 * 计算桌宠台词气泡窗口位置：优先头顶居中；空间不足自动翻到下方或左右侧，并严格钳制在当前屏工作区内。
 */
export function computePetSpeechBounds(
  petRect: WorkAreaRect,
  dock: BubbleDock,
  speechW: number,
  speechH: number,
  workArea: WorkAreaRect,
  pad = PET_PAD
): WorkAreaRect {
  const centerX = petRect.x + petRect.width / 2
  const visibleLeft = petRect.x + pad
  const visibleRight = petRect.x + petRect.width - pad
  const visibleTop = petRect.y + pad

  const minX = workArea.x + 8
  const maxX = Math.max(minX, workArea.x + workArea.width - speechW - 8)
  const minY = workArea.y + 8
  const maxY = Math.max(minY, workArea.y + workArea.height - speechH - 8)

  if (dock === 'left') {
    const x = Math.max(minX, Math.min(maxX, Math.round(visibleRight + 6)))
    const y = Math.max(minY, Math.min(maxY, Math.round(petRect.y + petRect.height / 2 - speechH / 2)))
    return { x, y, width: speechW, height: speechH }
  }
  if (dock === 'right') {
    const x = Math.max(minX, Math.min(maxX, Math.round(visibleLeft - speechW - 6)))
    const y = Math.max(minY, Math.min(maxY, Math.round(petRect.y + petRect.height / 2 - speechH / 2)))
    return { x, y, width: speechW, height: speechH }
  }

  let x = Math.round(centerX - speechW / 2)
  let y = Math.round(visibleTop - speechH - 6)
  if (y < minY) {
    // 顶部空间不足时改为左右侧展开，避免挡住角色面部
    const openRight = centerX < workArea.x + workArea.width / 2
    x = openRight ? Math.round(visibleRight + 6) : Math.round(visibleLeft - speechW - 6)
    y = Math.round(petRect.y + petRect.height / 2 - speechH / 2)
  }
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
    width: speechW,
    height: speechH
  }
}

/**
 * 计算固定尺寸毛玻璃右键菜单位置，确保绝不超出当前显示器工作区。
 */
export function computePetMenuBounds(
  cursor: { x: number; y: number },
  menuW: number,
  menuH: number,
  workArea: WorkAreaRect
): WorkAreaRect {
  const minX = workArea.x + 8
  const maxX = Math.max(minX, workArea.x + workArea.width - menuW - 8)
  const minY = workArea.y + 8
  const maxY = Math.max(minY, workArea.y + workArea.height - menuH - 8)
  return {
    x: Math.max(minX, Math.min(maxX, Math.round(cursor.x + 4))),
    y: Math.max(minY, Math.min(maxY, Math.round(cursor.y - menuH + 16))),
    width: menuW,
    height: menuH
  }
}

const POSE_FALLBACK_CHAIN: Record<PetPose, PetPose[]> = {
  idle: ['idle'],
  blink: ['blink', 'idle'],
  pet_head: ['pet_head', 'eat', 'idle'],
  poke_body: ['poke_body', 'alert', 'idle'],
  drag: ['drag', 'idle'],
  eat: ['eat', 'pet_head', 'idle'],
  alert: ['alert', 'poke_body', 'idle'],
  sleep: ['sleep', 'blink', 'idle'],
  watch_anime: ['watch_anime', 'idle'],
  walk: ['walk', 'idle'],
  peek_left: ['peek_left', 'idle'],
  peek_right: ['peek_right', 'peek_left', 'idle']
}

/**
 * 解析当前姿态对应素材（内置完整降级链 + 默认朝向镜像 + 无跑步表时的程序化轻盈弹跳）。
 */
export function resolvePetPoseAsset(
  manifest: Pick<PetSkinManifest, 'defaultFacing' | 'states'>,
  pose: PetPose,
  facing: PetFacing = manifest.defaultFacing
): ResolvedPetAsset {
  const chain = POSE_FALLBACK_CHAIN[pose] ?? ['idle']
  let resolvedPose: PetPose = 'idle'
  let asset: PetSpriteAsset = manifest.states.idle ?? { type: 'image', file: '' }

  for (const candidate of chain) {
    const hit = manifest.states[candidate]
    if (hit) {
      resolvedPose = candidate
      asset = hit
      break
    }
  }

  let mirrorX = false
  if (pose === 'peek_left' || pose === 'peek_right') {
    // 仅有单侧探头图时自动水平镜像到另一侧
    mirrorX =
      (pose === 'peek_right' && resolvedPose === 'peek_left') ||
      (pose === 'peek_left' && resolvedPose === 'peek_right')
  } else if (pose === 'walk' || pose === 'idle' || pose === 'watch_anime') {
    mirrorX = facing !== manifest.defaultFacing
  }

  const proceduralBounce = pose === 'walk' && resolvedPose !== 'walk'
  return { asset, resolvedPose, mirrorX, proceduralBounce }
}

/**
 * 切换挂件形态（桌宠 ↔ 极简悬浮球）时做原地坐标交接：
 * - 自由态：严格按视觉中心对齐原地切换
 * - 左右外侧贴边态：紧贴同一侧物理边缘并保持垂直中心一致
 */
export function transferWidgetPosition(
  fromPos: { x: number; y: number; dock: BubbleDock },
  fromSize: number,
  toSize: number,
  workArea: WorkAreaRect,
  toPad = PET_PAD
): { x: number; y: number } {
  const centerX = fromPos.x + fromSize / 2
  const centerY = fromPos.y + fromSize / 2
  const targetY = Math.round(centerY - toSize / 2)
  if (fromPos.dock === 'left') {
    return { x: workArea.x - toPad, y: targetY }
  }
  if (fromPos.dock === 'right') {
    return { x: workArea.x + workArea.width - toSize + toPad, y: targetY }
  }
  return { x: Math.round(centerX - toSize / 2), y: targetY }
}

/**
 * 好感等级（纯正向累加，每升一级平滑递增所需经验）。
 */
export function computeAffectionLevel(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp))
  return Math.floor(Math.sqrt(safeXp / 10)) + 1
}

export function pickDialogueLine(
  pack: PetDialoguePack,
  bucket: PetDialogueBucket,
  lastLine?: string | null
): string | null {
  const lines = pack[bucket]
  if (!lines || lines.length === 0) return null
  if (lines.length === 1) return lines[0]
  const pool = lastLine ? lines.filter((l) => l !== lastLine) : lines
  const target = pool.length > 0 ? pool : lines
  const idx = Math.floor(Math.random() * target.length)
  return target[idx]
}

/**
 * 纯几何判断光标是否落在桌宠有效胶囊命中盒内（与 PetView.tsx 的 clipPath 计算严格一致）。
 * 供主进程通过 GetCursorPos 绕过 Windows UIPI 对提权窗口（如任务管理器）鼠标转发的拦截。
 */
export function isPointInPetHitBox(
  cursor: { x: number; y: number },
  winRect: { x: number; y: number; width: number; height: number },
  hitBox: PetSkinHitBox,
  dock: BubbleDock,
  pad = PET_PAD
): boolean {
  const innerW = winRect.width - pad * 2
  const innerH = winRect.height - pad * 2
  if (innerW <= 0 || innerH <= 0) return false
  const hitBoxX =
    dock === 'left' ? 0 : dock === 'right' ? Math.max(0, 1 - hitBox.w) : hitBox.x
  const left = winRect.x + pad + hitBoxX * innerW
  const right = left + hitBox.w * innerW
  const top = winRect.y + pad + hitBox.y * innerH
  const bottom = top + hitBox.h * innerH
  return cursor.x >= left && cursor.x <= right && cursor.y >= top && cursor.y <= bottom
}

/**
 * 纯几何判断光标是否落在极简悬浮球圆本体内（与 BubbleView.tsx / styles.css 半藏偏移一致）。
 */
export function isPointInBubbleOrb(
  cursor: { x: number; y: number },
  winRect: { x: number; y: number; width: number; height: number },
  dock: BubbleDock,
  hasAlert: boolean,
  expanded: boolean,
  orbSize = 56
): boolean {
  const shiftRatio = expanded || dock === 'free' ? 0 : hasAlert ? 0.22 : 0.44
  const shiftX =
    dock === 'right' ? orbSize * shiftRatio : dock === 'left' ? -orbSize * shiftRatio : 0
  const centerX = winRect.x + winRect.width / 2 + shiftX
  const centerY = winRect.y + winRect.height / 2
  const radius = orbSize / 2 + 1
  return Math.hypot(cursor.x - centerX, cursor.y - centerY) <= radius
}
