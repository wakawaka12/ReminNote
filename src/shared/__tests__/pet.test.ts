import { describe, expect, it } from 'vitest'
import { getOuterDockCapabilities } from '../bubble'
import {
  PET_MENU_HEIGHT,
  PET_MENU_WIDTH,
  PET_PAD,
  PET_SPEECH_HEIGHT_ACTION,
  PET_SPEECH_HEIGHT_COMPACT,
  PET_SPEECH_WIDTH,
  PET_WIN_SIZES,
  computeAffectionLevel,
  computePetMenuBounds,
  computePetSpeechBounds,
  isPointInBubbleOrb,
  isPointInPetHitBox,
  pickDialogueLine,
  resolvePetPoseAsset,
  snapPetPosition,
  stepPetPatrol,
  transferWidgetPosition
} from '../pet'

const PRIMARY = { x: 0, y: 0, width: 2048, height: 1104 }
const LEFT_SECONDARY = { x: -1152, y: -542, width: 1152, height: 2000 }

describe('shared/pet', () => {
  it('双屏接缝 x=0 不误触发左半藏，外侧物理边缘正常半藏', () => {
    const winSize = PET_WIN_SIZES.md
    const capsPrimary = getOuterDockCapabilities(PRIMARY, [PRIMARY, LEFT_SECONDARY], 500)
    expect(capsPrimary.canDockLeft).toBe(false)
    expect(capsPrimary.canDockRight).toBe(true)

    // 停在主屏左边缘（中缝 x=0）应保持 free 不半藏
    const atSeam = snapPetPosition(-10, 400, winSize, PRIMARY, capsPrimary)
    expect(atSeam.dock).toBe('free')
    expect(atSeam.onTaskbar).toBe(false)

    // 停在主屏最右侧外边应吸附 right 半藏
    const atRight = snapPetPosition(PRIMARY.width - winSize + 15, 400, winSize, PRIMARY, capsPrimary)
    expect(atRight.dock).toBe('right')
    expect(atRight.x).toBe(PRIMARY.width - winSize + PET_PAD)
    expect(atRight.onTaskbar).toBe(false)

    // 副屏最左侧外边应吸附 left 半藏
    const capsLeft = getOuterDockCapabilities(LEFT_SECONDARY, [PRIMARY, LEFT_SECONDARY], 300)
    expect(capsLeft.canDockLeft).toBe(true)
    expect(capsLeft.canDockRight).toBe(false)
    const atOuterLeft = snapPetPosition(LEFT_SECONDARY.x - 10, 300, winSize, LEFT_SECONDARY, capsLeft)
    expect(atOuterLeft.dock).toBe('left')
    expect(atOuterLeft.x).toBe(LEFT_SECONDARY.x - PET_PAD)
  })

  it('距底边 48px 内吸附任务栏并开启 onTaskbar，高处摆放不被强拉', () => {
    const winSize = PET_WIN_SIZES.md
    const taskbarY = PRIMARY.height - winSize + PET_PAD - 2
    const nearBottom = snapPetPosition(800, taskbarY - 30, winSize, PRIMARY)
    expect(nearBottom.dock).toBe('free')
    expect(nearBottom.onTaskbar).toBe(true)
    expect(nearBottom.y).toBe(taskbarY)

    const highUp = snapPetPosition(800, 260, winSize, PRIMARY)
    expect(highUp.dock).toBe('free')
    expect(highUp.onTaskbar).toBe(false)
    expect(highUp.y).toBe(260)
  })

  it('任务栏巡逻到达左右边界自动折返', () => {
    const winSize = PET_WIN_SIZES.md
    const maxX = PRIMARY.width - winSize + PET_PAD - 4
    const hitRight = stepPetPatrol(maxX - 1, 'right', 2, winSize, PRIMARY)
    expect(hitRight.x).toBe(maxX)
    expect(hitRight.facing).toBe('left')

    const minX = -PET_PAD + 4
    const hitLeft = stepPetPatrol(minX + 1, 'left', 2, winSize, PRIMARY)
    expect(hitLeft.x).toBe(minX)
    expect(hitLeft.facing).toBe('right')
  })

  it('台词气泡与右键菜单严格 clamp 在当前屏工作区内', () => {
    const winSize = PET_WIN_SIZES.md
    // 贴顶时自动改为侧边显示
    const topSpeech = computePetSpeechBounds(
      { x: 100, y: 0, width: winSize, height: winSize },
      'free',
      PET_SPEECH_WIDTH,
      PET_SPEECH_HEIGHT_COMPACT,
      PRIMARY
    )
    expect(topSpeech.y).toBeGreaterThanOrEqual(8)
    expect(topSpeech.x).toBeGreaterThanOrEqual(8)

    // 右贴边时气泡在角色左侧
    const rightDockSpeech = computePetSpeechBounds(
      { x: PRIMARY.width - winSize + PET_PAD, y: 500, width: winSize, height: winSize },
      'right',
      PET_SPEECH_WIDTH,
      PET_SPEECH_HEIGHT_ACTION,
      PRIMARY
    )
    expect(rightDockSpeech.x + rightDockSpeech.width).toBeLessThanOrEqual(PRIMARY.width - 8)
    expect(rightDockSpeech.x).toBeLessThan(PRIMARY.width - winSize + PET_PAD)

    const menu = computePetMenuBounds({ x: 2040, y: 1090 }, PET_MENU_WIDTH, PET_MENU_HEIGHT, PRIMARY)
    expect(menu.x + menu.width).toBeLessThanOrEqual(PRIMARY.width - 8)
    expect(menu.y + menu.height).toBeLessThanOrEqual(PRIMARY.height - 8)
  })

  it('姿态解析支持缺帧降级、单侧探头自动镜像与无跑步表弹跳', () => {
    const minimal = {
      defaultFacing: 'right' as const,
      states: {
        idle: { type: 'image' as const, file: 'idle.png' },
        peek_left: { type: 'image' as const, file: 'peek_left.png' }
      }
    }
    const walkRes = resolvePetPoseAsset(minimal, 'walk', 'left')
    expect(walkRes.resolvedPose).toBe('idle')
    expect(walkRes.proceduralBounce).toBe(true)
    expect(walkRes.mirrorX).toBe(true)

    const peekRightRes = resolvePetPoseAsset(minimal, 'peek_right', 'right')
    expect(peekRightRes.resolvedPose).toBe('peek_left')
    expect(peekRightRes.mirrorX).toBe(true)

    const fullPeek = {
      defaultFacing: 'right' as const,
      states: {
        idle: { type: 'image' as const, file: 'idle.png' },
        peek_left: { type: 'image' as const, file: 'peek_left.png' },
        peek_right: { type: 'image' as const, file: 'peek_right.png' }
      }
    }
    expect(resolvePetPoseAsset(fullPeek, 'peek_right').mirrorX).toBe(false)
  })

  it('好感等级平滑递增，台词避免连续重复', () => {
    expect(computeAffectionLevel(0)).toBe(1)
    expect(computeAffectionLevel(10)).toBe(2)
    expect(computeAffectionLevel(40)).toBe(3)
    expect(computeAffectionLevel(-5)).toBe(1)

    const pack = { tapHead: ['A', 'B'] }
    expect(pickDialogueLine(pack, 'tapHead', 'A')).toBe('B')
    expect(pickDialogueLine(pack, 'feed')).toBeNull()
  })

  it('尺寸从 sm 放大到 lg 时正确重算右贴边与任务栏吸附，禁用贴边时保持 free', () => {
    const smSize = PET_WIN_SIZES.sm
    const lgSize = PET_WIN_SIZES.lg
    const smRightX = PRIMARY.width - smSize + PET_PAD
    const smTaskbarY = PRIMARY.height - smSize + PET_PAD - 2

    const resizedRight = snapPetPosition(smRightX, smTaskbarY, lgSize, PRIMARY, {
      canDockLeft: true,
      canDockRight: true
    })
    expect(resizedRight.dock).toBe('right')
    expect(resizedRight.x).toBe(PRIMARY.width - lgSize + PET_PAD)
    expect(resizedRight.y).toBe(PRIMARY.height - lgSize + PET_PAD - 2)
    expect(resizedRight.onTaskbar).toBe(false)

    const noEdgeDock = snapPetPosition(smRightX, smTaskbarY, lgSize, PRIMARY, {
      canDockLeft: false,
      canDockRight: false
    })
    expect(noEdgeDock.dock).toBe('free')
    expect(noEdgeDock.onTaskbar).toBe(true)
    expect(noEdgeDock.y).toBe(PRIMARY.height - lgSize + PET_PAD - 2)
  })

  it('桌宠与悬浮球原地切换时保持视觉中心对齐，左右贴边态紧贴同一外侧边缘', () => {
    const petSize = PET_WIN_SIZES.md // 168
    const bubbleSize = 96

    // 自由态：168px 桌宠切 96px 悬浮球再切回，视觉中心严格重合
    const petFree = { x: 800, y: 400, dock: 'free' as const }
    const toBubble = transferWidgetPosition(petFree, petSize, bubbleSize, PRIMARY, PET_PAD)
    expect(toBubble.x + bubbleSize / 2).toBe(petFree.x + petSize / 2)
    expect(toBubble.y + bubbleSize / 2).toBe(petFree.y + petSize / 2)

    const backToPet = transferWidgetPosition(
      { ...toBubble, dock: 'free' },
      bubbleSize,
      petSize,
      PRIMARY,
      PET_PAD
    )
    expect(backToPet).toEqual({ x: petFree.x, y: petFree.y })

    // 右贴边：切悬浮球仍紧贴主屏右侧且垂直中心一致
    const petRight = { x: PRIMARY.width - petSize + PET_PAD, y: 360, dock: 'right' as const }
    const bubbleRight = transferWidgetPosition(petRight, petSize, bubbleSize, PRIMARY, PET_PAD)
    expect(bubbleRight.x).toBe(PRIMARY.width - bubbleSize + PET_PAD)
    expect(bubbleRight.y + bubbleSize / 2).toBe(petRight.y + petSize / 2)

    // 左贴边：切桌宠仍紧贴副屏左侧且垂直中心一致
    const bubbleLeft = { x: LEFT_SECONDARY.x - PET_PAD, y: 200, dock: 'left' as const }
    const petLeft = transferWidgetPosition(bubbleLeft, bubbleSize, petSize, LEFT_SECONDARY, PET_PAD)
    expect(petLeft.x).toBe(LEFT_SECONDARY.x - PET_PAD)
    expect(petLeft.y + petSize / 2).toBe(bubbleLeft.y + bubbleSize / 2)
  })

  it('isPointInPetHitBox 与 isPointInBubbleOrb 精确匹配自由态与贴边态命中区', () => {
    const petRect = { x: 100, y: 200, width: 168, height: 168 }
    const hitBox = { x: 0.2, y: 0.1, w: 0.6, h: 0.8, headRatio: 0.45 }
    // 自由态中心命中，外围 20px 透明区点透
    expect(isPointInPetHitBox({ x: 184, y: 284 }, petRect, hitBox, 'free', 20)).toBe(true)
    expect(isPointInPetHitBox({ x: 105, y: 284 }, petRect, hitBox, 'free', 20)).toBe(false)
    // 左贴边命中区靠左 (hitBoxX = 0)，右贴边靠右 (hitBoxX = 0.4)
    expect(isPointInPetHitBox({ x: 125, y: 284 }, petRect, hitBox, 'left', 20)).toBe(true)
    expect(isPointInPetHitBox({ x: 240, y: 284 }, petRect, hitBox, 'left', 20)).toBe(false)
    expect(isPointInPetHitBox({ x: 240, y: 284 }, petRect, hitBox, 'right', 20)).toBe(true)
    expect(isPointInPetHitBox({ x: 125, y: 284 }, petRect, hitBox, 'right', 20)).toBe(false)

    // 悬浮球自由态与右半藏偏移
    const bubbleRect = { x: 500, y: 300, width: 96, height: 96 }
    expect(isPointInBubbleOrb({ x: 548, y: 348 }, bubbleRect, 'free', false, false)).toBe(true)
    expect(isPointInBubbleOrb({ x: 510, y: 348 }, bubbleRect, 'free', false, false)).toBe(false)
    // 右半藏：圆心右移 0.44 * 56 = 24.64 -> centerX ≈ 572.64
    expect(isPointInBubbleOrb({ x: 580, y: 348 }, bubbleRect, 'right', false, false)).toBe(true)
    expect(isPointInBubbleOrb({ x: 530, y: 348 }, bubbleRect, 'right', false, false)).toBe(false)
    // 展开态回到中心
    expect(isPointInBubbleOrb({ x: 530, y: 348 }, bubbleRect, 'right', false, true)).toBe(true)
  })
})
