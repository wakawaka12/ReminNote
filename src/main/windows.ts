import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { BrowserWindow, screen } from 'electron'
import {
  BUBBLE_ORB_PAD,
  BUBBLE_WIN_SIZE,
  clampBubbleRect,
  getOuterDockCapabilities,
  snapBubblePosition,
  type BubblePos,
  type WorkAreaRect
} from '../shared/bubble'
import {
  PET_MENU_HEIGHT,
  PET_MENU_WIDTH,
  PET_PAD,
  PET_SPEECH_HEIGHT_ACTION,
  PET_SPEECH_HEIGHT_COMPACT,
  PET_SPEECH_WIDTH,
  computePetMenuBounds,
  computePetSpeechBounds,
  getPetWinSize,
  snapPetPosition,
  type PetSnapResult
} from '../shared/pet'
import type { BubbleDock, GlassMaterial, PetScale } from '../shared/types'

export { clampBubbleRect, getOuterDockCapabilities, snapBubblePosition, type BubblePos }

const BUBBLE_CARD_WIDTH = 316
const BUBBLE_CARD_HEIGHT = 236
const SIDE_WIN_WIDTH = 340

/**
 * 锁定固定尺寸调用 setBounds，规避 Windows 125%/150% 缩放下 setPosition 导致窗口尺寸逐帧膨胀的 bug。
 */
export function setBubbleBounds(win: BrowserWindow, x: number, y: number): void {
  win.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: BUBBLE_WIN_SIZE,
    height: BUBBLE_WIN_SIZE
  })
}

/**
 * 返回跨多屏水平拖拽范围：水平取所有显示器并集，垂直取光标所在显示器的工作区（避开任务栏）。
 */
export function getVirtualDragBounds(cursorPoint: { x: number; y: number }): WorkAreaRect {
  const curDisplay = screen.getDisplayNearestPoint(cursorPoint)
  const displays = screen.getAllDisplays()
  let minX = curDisplay.workArea.x
  let maxX = curDisplay.workArea.x + curDisplay.workArea.width
  for (const d of displays) {
    minX = Math.min(minX, d.workArea.x)
    maxX = Math.max(maxX, d.workArea.x + d.workArea.width)
  }
  return {
    x: minX,
    y: curDisplay.workArea.y,
    width: maxX - minX,
    height: curDisplay.workArea.height
  }
}

/**
 * 查询 Windows「透明效果」总开关（EnableTransparency）。
 * 为 0 时 DWM 会把所有 acrylic/mica 窗口强制降级为纯色底面。
 */
export function queryWindowsTransparencyEnabled(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(true)
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        '/v',
        'EnableTransparency'
      ],
      { timeout: 3_000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve(true)
          return
        }
        resolve(!/EnableTransparency\s+REG_DWORD\s+0x0\b/i.test(String(stdout)))
      }
    )
  })
}

export type AppWindows = {
  bubble: BrowserWindow
  bubbleCard: BrowserWindow
  side: BrowserWindow
  capture: BrowserWindow
  main: BrowserWindow
  pet: BrowserWindow
  petSpeech: BrowserWindow
  petMenu: BrowserWindow
}

function loadHash(win: BrowserWindow, hash: string): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}#${hash}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  }
}

const glassRefreshTimers = new WeakMap<BrowserWindow, NodeJS.Timeout>()

function resolveWindowMaterial(material: GlassMaterial, forceAcrylicPopup: boolean): GlassMaterial {
  if (!forceAcrylicPopup) return material
  return material === 'none' ? 'none' : 'acrylic'
}

function applyNativeMaterial(win: BrowserWindow, material: GlassMaterial): string | null {
  if (process.platform !== 'win32') return null
  try {
    win.setBackgroundMaterial(material)
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

/**
 * 立即重绑原生 DWM 材质；若窗口当前可见且启用了磨砂，额外延迟 60ms 补刷一次并触发重绘，
 * 避免 Electron 38 + Windows 11 在 show / showInactive / setBounds / restore 映射完成后丢帧。
 */
export function refreshWindowMaterialNow(
  win: BrowserWindow,
  material: GlassMaterial,
  forceAcrylicPopup = false
): string | null {
  if (process.platform !== 'win32' || win.isDestroyed()) return null
  const target = resolveWindowMaterial(material, forceAcrylicPopup)
  const err = applyNativeMaterial(win, target)

  const prevTimer = glassRefreshTimers.get(win)
  if (prevTimer) {
    clearTimeout(prevTimer)
    glassRefreshTimers.delete(win)
  }

  if (target !== 'none' && win.isVisible()) {
    const timer = setTimeout(() => {
      glassRefreshTimers.delete(win)
      if (!win.isDestroyed() && win.isVisible()) {
        applyNativeMaterial(win, target)
        win.webContents.invalidate()
      }
    }, 60)
    glassRefreshTimers.set(win, timer)
  }
  return err
}

/**
 * 监听窗口显示、还原、取消最大化、聚焦事件，自动重绑原生磨砂材质并清理定时器。
 */
export function bindGlassMaterialGuard(
  win: BrowserWindow,
  getMaterial: () => GlassMaterial,
  forceAcrylicPopup = false
): void {
  const reapply = (): void => {
    const mat = getMaterial()
    if (mat === 'none') return
    refreshWindowMaterialNow(win, mat, forceAcrylicPopup)
  }
  win.on('show', reapply)
  win.on('restore', reapply)
  win.on('unmaximize', reapply)
  win.on('focus', reapply)
  win.on('closed', () => {
    const prevTimer = glassRefreshTimers.get(win)
    if (prevTimer) {
      clearTimeout(prevTimer)
      glassRefreshTimers.delete(win)
    }
  })
}

export function reapplyAllGlassMaterials(windows: AppWindows, material: GlassMaterial): string | null {
  const errs = [
    refreshWindowMaterialNow(windows.main, material, false),
    refreshWindowMaterialNow(windows.side, material, false),
    refreshWindowMaterialNow(windows.bubbleCard, material, true),
    refreshWindowMaterialNow(windows.capture, material, true),
    refreshWindowMaterialNow(windows.petSpeech, material, true),
    refreshWindowMaterialNow(windows.petMenu, material, true)
  ]
  return errs.find((e) => e !== null) ?? null
}

export function clampBubbleY(y: number, height: number): number {
  const { workArea } = screen.getPrimaryDisplay()
  const minY = workArea.y + 4
  const maxY = Math.max(minY, workArea.y + workArea.height - height - 4)
  return Math.max(minY, Math.min(maxY, Math.round(y)))
}

/**
 * 按当前所在显示器与双屏外侧边缘关系计算吸附停靠位（接缝处保持完整浮球不半藏）。
 */
export function snapBubbleToDisplay(x: number, y: number): BubblePos {
  const centerY = y + BUBBLE_WIN_SIZE / 2
  const display = screen.getDisplayNearestPoint({
    x: x + BUBBLE_WIN_SIZE / 2,
    y: centerY
  })
  const allBounds = screen.getAllDisplays().map((d) => d.bounds)
  const caps = getOuterDockCapabilities(display.bounds, allBounds, centerY)
  return snapBubblePosition(
    x,
    y,
    BUBBLE_WIN_SIZE,
    BUBBLE_WIN_SIZE,
    display.workArea,
    36,
    BUBBLE_ORB_PAD,
    caps
  )
}

export function createBubbleWindow(preloadPath: string, savedPos?: BubblePos | null): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = BUBBLE_WIN_SIZE
  const height = BUBBLE_WIN_SIZE
  const initial = savedPos
    ? snapBubbleToDisplay(savedPos.x, savedPos.y)
    : {
        x: workArea.x + workArea.width - width + BUBBLE_ORB_PAD,
        y: Math.round(workArea.y + (workArea.height - height) / 2),
        dock: 'right' as BubbleDock
      }
  const win = new BrowserWindow({
    width,
    height,
    minWidth: width,
    maxWidth: width,
    minHeight: height,
    maxHeight: height,
    x: initial.x,
    y: initial.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    focusable: false, // S3：不抢前台窗口焦点
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  // S2：空白区默认鼠标穿透，仅移入气泡本体时关闭穿透
  win.setIgnoreMouseEvents(true, { forward: true })
  win.setAlwaysOnTop(true, 'screen-saver')
  loadHash(win, 'bubble')
  win.once('ready-to-show', () => win.showInactive())
  return win
}

export function createBubbleCardWindow(preloadPath: string, material: GlassMaterial): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = BUBBLE_CARD_WIDTH
  const height = BUBBLE_CARD_HEIGHT
  // 无焦点弹窗统一使用 Acrylic：Mica 在失焦后会退化为纯色底面，Acrylic 可持续保持磨砂透出
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 64,
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    frame: false,
    transparent: cardMaterial === 'none',
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' && cardMaterial !== 'none' ? cardMaterial : undefined,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    // 保持 focusable: true + showInactive()：规避 Windows 上 focusable: false 反复 hide/show 后点击事件丢失的 Electron bug
    focusable: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  applyNativeMaterial(win, cardMaterial)
  win.setAlwaysOnTop(true, 'screen-saver')
  loadHash(win, 'bubble-card')
  return win
}

export function createSideWindow(preloadPath: string, material: GlassMaterial): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 340
  const height = Math.min(680, workArea.height - 48)
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 8,
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    frame: false,
    transparent: material === 'none',
    backgroundColor: material === 'none' ? '#00000000' : '#00000000',
    backgroundMaterial: process.platform === 'win32' && material !== 'none' ? material : undefined,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  applyNativeMaterial(win, material)
  loadHash(win, 'side')
  return win
}

export function createCaptureWindow(preloadPath: string, material: GlassMaterial): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 560
  const height = 244
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  const win = new BrowserWindow({
    width,
    height,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + workArea.height * 0.22),
    frame: false,
    transparent: cardMaterial === 'none',
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' && cardMaterial !== 'none' ? cardMaterial : undefined,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  applyNativeMaterial(win, cardMaterial)
  win.setAlwaysOnTop(true, 'floating')
  loadHash(win, 'capture')
  win.on('blur', () => {
    if (win.isVisible()) win.hide()
  })
  return win
}

export function createMainWindow(preloadPath: string, material: GlassMaterial, iconPath: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 640,
    minWidth: 820,
    minHeight: 540,
    frame: false,
    transparent: false,
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' && material !== 'none' ? material : undefined,
    icon: iconPath,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  applyNativeMaterial(win, material)
  loadHash(win, 'main')
  return win
}

export function positionBubble(win: BrowserWindow, pos?: BubblePos | null): void {
  if (pos) {
    const snapped = snapBubbleToDisplay(pos.x, pos.y)
    setBubbleBounds(win, snapped.x, snapped.y)
    return
  }
  const [curX, curY] = win.getPosition()
  const { workArea } = screen.getDisplayNearestPoint({
    x: curX + BUBBLE_WIN_SIZE / 2,
    y: curY + BUBBLE_WIN_SIZE / 2
  })
  const clamped = clampBubbleRect(curX, curY, BUBBLE_WIN_SIZE, BUBBLE_WIN_SIZE, workArea)
  setBubbleBounds(win, clamped.x, clamped.y)
}

export function positionBubbleCard(
  win: BrowserWindow,
  anchorWin: BrowserWindow | undefined,
  dock: BubbleDock,
  anchorSize: number = BUBBLE_WIN_SIZE,
  anchorPad: number = BUBBLE_ORB_PAD
): void {
  const refPoint =
    anchorWin && !anchorWin.isDestroyed()
      ? (() => {
          const [bx, by] = anchorWin.getPosition()
          return { x: bx + anchorSize / 2, y: by + anchorSize / 2 }
        })()
      : null
  const { workArea } = refPoint ? screen.getDisplayNearestPoint(refPoint) : screen.getPrimaryDisplay()
  const cardW = BUBBLE_CARD_WIDTH
  const cardH = BUBBLE_CARD_HEIGHT
  let targetX = workArea.x + workArea.width - cardW - 64
  let targetY = Math.round(workArea.y + (workArea.height - cardH) / 2)
  if (anchorWin && !anchorWin.isDestroyed()) {
    const [bx, by] = anchorWin.getPosition()
    const orbLeft = bx + anchorPad
    const orbRight = bx + anchorSize - anchorPad
    const anchorCenterX = bx + anchorSize / 2
    const workCenterX = workArea.x + workArea.width / 2
    const openRight = dock === 'left' || (dock === 'free' && anchorCenterX < workCenterX)
    targetX = openRight
      ? Math.min(workArea.x + workArea.width - cardW - 8, orbRight + 8)
      : Math.max(workArea.x + 8, orbLeft - cardW - 8)
    const minY = workArea.y + 8
    const maxY = Math.max(minY, workArea.y + workArea.height - cardH - 8)
    targetY = Math.max(minY, Math.min(maxY, Math.round(by + anchorSize / 2 - cardH / 2)))
  }
  win.setBounds({ x: targetX, y: targetY, width: cardW, height: cardH })
}

export function positionSideWindow(
  win: BrowserWindow,
  dock: BubbleDock,
  anchorWin?: BrowserWindow,
  anchorSize: number = BUBBLE_WIN_SIZE
): void {
  const { workArea } =
    anchorWin && !anchorWin.isDestroyed()
      ? (() => {
          const [bx, by] = anchorWin.getPosition()
          return screen.getDisplayNearestPoint({
            x: bx + anchorSize / 2,
            y: by + anchorSize / 2
          })
        })()
      : screen.getPrimaryDisplay()
  const width = SIDE_WIN_WIDTH
  const height = Math.min(680, workArea.height - 48)
  const x = dock === 'left' ? workArea.x + 8 : workArea.x + workArea.width - width - 8
  const y = Math.round(workArea.y + (workArea.height - height) / 2)
  win.setBounds({ x, y, width, height })
}

/**
 * 锁定固定尺寸调用 setBounds，规避 Windows 125%/150% DPI 下 setPosition 导致的逐帧窗口膨胀。
 */
export function setPetBounds(win: BrowserWindow, x: number, y: number, winSize: number): void {
  win.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: winSize,
    height: winSize
  })
}

export function snapPetToDisplay(
  x: number,
  y: number,
  winSize: number,
  allowEdgeDock = true
): PetSnapResult {
  const centerY = y + winSize / 2
  const display = screen.getDisplayNearestPoint({
    x: x + winSize / 2,
    y: centerY
  })
  const allBounds = screen.getAllDisplays().map((d) => d.bounds)
  const caps = allowEdgeDock
    ? getOuterDockCapabilities(display.bounds, allBounds, centerY)
    : { canDockLeft: false, canDockRight: false }
  return snapPetPosition(x, y, winSize, display.workArea, caps)
}

export function createPetWindow(
  preloadPath: string,
  scale: PetScale,
  savedPos?: BubblePos | null,
  showInitially = false,
  allowEdgeDock = true
): BrowserWindow {
  const winSize = getPetWinSize(scale)
  const { workArea } = screen.getPrimaryDisplay()
  const defaultX = Math.round(workArea.x + workArea.width - winSize - 72)
  const defaultY = Math.round(workArea.y + workArea.height - winSize + PET_PAD - 2)
  const initial = savedPos
    ? snapPetToDisplay(savedPos.x, savedPos.y, winSize, allowEdgeDock)
    : snapPetToDisplay(defaultX, defaultY, winSize, allowEdgeDock)

  const win = new BrowserWindow({
    width: winSize,
    height: winSize,
    minWidth: winSize,
    maxWidth: winSize,
    minHeight: winSize,
    maxHeight: winSize,
    x: initial.x,
    y: initial.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  win.setIgnoreMouseEvents(true, { forward: true })
  win.setAlwaysOnTop(true, 'screen-saver')
  loadHash(win, 'pet')
  if (showInitially) {
    win.once('ready-to-show', () => win.showInactive())
  }
  return win
}

export function createPetSpeechWindow(preloadPath: string, material: GlassMaterial): BrowserWindow {
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  const win = new BrowserWindow({
    width: PET_SPEECH_WIDTH,
    height: PET_SPEECH_HEIGHT_COMPACT,
    x: 100,
    y: 100,
    frame: false,
    transparent: cardMaterial === 'none',
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' && cardMaterial !== 'none' ? cardMaterial : undefined,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    focusable: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  applyNativeMaterial(win, cardMaterial)
  win.setAlwaysOnTop(true, 'screen-saver')
  loadHash(win, 'pet-speech')
  return win
}

export function createPetMenuWindow(preloadPath: string, material: GlassMaterial): BrowserWindow {
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  const win = new BrowserWindow({
    width: PET_MENU_WIDTH,
    height: PET_MENU_HEIGHT,
    minWidth: PET_MENU_WIDTH,
    maxWidth: PET_MENU_WIDTH,
    minHeight: PET_MENU_HEIGHT,
    maxHeight: PET_MENU_HEIGHT,
    x: 100,
    y: 100,
    frame: false,
    transparent: cardMaterial === 'none',
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' && cardMaterial !== 'none' ? cardMaterial : undefined,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    focusable: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  applyNativeMaterial(win, cardMaterial)
  win.setAlwaysOnTop(true, 'screen-saver')
  loadHash(win, 'pet-menu')
  return win
}

export function positionPetSpeech(
  win: BrowserWindow,
  petWin: BrowserWindow,
  dock: BubbleDock,
  petWinSize: number,
  hasAction: boolean
): void {
  const [px, py] = petWin.getPosition()
  const { workArea } = screen.getDisplayNearestPoint({
    x: px + petWinSize / 2,
    y: py + petWinSize / 2
  })
  const speechH = hasAction ? PET_SPEECH_HEIGHT_ACTION : PET_SPEECH_HEIGHT_COMPACT
  const bounds = computePetSpeechBounds(
    { x: px, y: py, width: petWinSize, height: petWinSize },
    dock,
    PET_SPEECH_WIDTH,
    speechH,
    workArea
  )
  win.setBounds(bounds)
}

export function positionPetMenu(win: BrowserWindow, cursor: { x: number; y: number }): void {
  const { workArea } = screen.getDisplayNearestPoint(cursor)
  const bounds = computePetMenuBounds(cursor, PET_MENU_WIDTH, PET_MENU_HEIGHT, workArea)
  win.setBounds(bounds)
}

export function setWindowMaterialSafe(win: BrowserWindow, material: GlassMaterial): string | null {
  return applyNativeMaterial(win, material)
}

export function setBubbleCardMaterialSafe(win: BrowserWindow, material: GlassMaterial): string | null {
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  return applyNativeMaterial(win, cardMaterial)
}

export function setCaptureMaterialSafe(win: BrowserWindow, material: GlassMaterial): string | null {
  const cardMaterial: GlassMaterial = material === 'none' ? 'none' : 'acrylic'
  return applyNativeMaterial(win, cardMaterial)
}
