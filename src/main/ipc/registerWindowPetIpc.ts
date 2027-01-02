import { clipboard, dialog, ipcMain, screen } from 'electron'
import { BUBBLE_WIN_SIZE } from '../../shared/bubble'
import { getWorkDate } from '../../shared/date'
import { parseCaptureInput } from '../../shared/nlp'
import { PET_HOVER_OPEN_DELAY_MS, PET_PAD, getPetWinSize } from '../../shared/pet'
import { isWithinQuietHours } from '../../shared/scheduler'
import type {
  CaptureImageDraft,
  GlassMaterial,
  PetScale,
  SkinId,
  WidgetMode
} from '../../shared/types'
import { saveAttachmentFromFile, saveAttachmentPng } from '../storage'
import {
  clampBubbleRect,
  createPetWindow,
  getVirtualDragBounds,
  positionBubbleCard,
  positionPetMenu,
  reapplyAllGlassMaterials,
  refreshWindowMaterialNow,
  setBubbleBounds,
  setPetBounds,
  snapBubbleToDisplay,
  snapPetToDisplay
} from '../windows'
import type { MainIpcContext } from './types'

const BUBBLE_OPEN_DELAY_MS = 280
const BUBBLE_HIDE_DELAY_MS = 260

export function registerWindowPetIpc(ctx: MainIpcContext): void {
  const { state } = ctx

  let bubbleDragStartCursorX = 0
  let bubbleDragStartCursorY = 0
  let bubbleDragStartWinX = 0
  let bubbleDragStartWinY = 0
  let petDragStartCursorX = 0
  let petDragStartCursorY = 0
  let petDragStartWinX = 0
  let petDragStartWinY = 0

  ipcMain.handle('state:get', (e) => {
    ctx.syncStateFromDb()
    ctx.refreshWindowsTransparency()
    const mainWc = ctx.getWindows()?.main.webContents
    const isMain = Boolean(mainWc && !mainWc.isDestroyed() && e.sender === mainWc)
    return isMain ? state : ctx.buildRedactedState()
  })

  ipcMain.handle('skin:set', (_e, skin: SkinId) => {
    state.skin = skin
    ctx.getDb()?.setSetting('skin', skin)
    ctx.syncNativeTheme(skin)
    const windows = ctx.getWindows()
    if (windows) {
      state.materialError = reapplyAllGlassMaterials(windows, state.material)
    }
    ctx.broadcast()
  })

  ipcMain.handle('material:set', (_e, material: GlassMaterial) => {
    state.material = material
    ctx.getDb()?.setSetting('material', material)
    const windows = ctx.getWindows()
    if (windows) {
      state.materialError = reapplyAllGlassMaterials(windows, material)
    }
    ctx.showToast(state.materialError ? `材质降级：${state.materialError}` : `原生材质已切换为 ${material}`)
    ctx.refreshWindowsTransparency()
    ctx.broadcast()
  })

  ipcMain.handle('opacity:set', (_e, opacity: number) => {
    state.opacity = Math.max(30, Math.min(75, Math.round(opacity)))
    ctx.getDb()?.setSetting('opacity', String(state.opacity))
    ctx.broadcast()
  })

  ipcMain.handle('boundary:set', (_e, hour: number) => {
    const next = Math.max(0, Math.min(6, Math.round(hour)))
    state.dayBoundaryHour = next
    ctx.getDb()?.setSetting('dayBoundaryHour', String(next))
    ctx.syncStateFromDb()
    ctx.showToast(`换日时间已设为 ${String(next).padStart(2, '0')}:00`)
  })

  ipcMain.handle('quiet:set', (_e, payload: { enabled: boolean; start: string; end: string }) => {
    const db = ctx.getDb()
    state.quietEnabled = Boolean(payload.enabled)
    if (/^\d{2}:\d{2}$/.test(payload.start)) state.quietStart = payload.start
    if (/^\d{2}:\d{2}$/.test(payload.end)) state.quietEnd = payload.end
    db?.setSetting('quietEnabled', state.quietEnabled ? '1' : '0')
    db?.setSetting('quietStart', state.quietStart)
    db?.setSetting('quietEnd', state.quietEnd)
    const wasQuiet = state.inQuietHours
    state.inQuietHours = isWithinQuietHours(
      new Date(),
      state.quietEnabled,
      state.quietStart,
      state.quietEnd
    )
    if (wasQuiet && !state.inQuietHours && state.deferredAlerts.length > 0) {
      void ctx.flushDeferredAlerts('免打扰已结束')
    } else {
      ctx.showToast(
        state.quietEnabled
          ? `免打扰已开启：${state.quietStart}–${state.quietEnd}`
          : '已关闭免打扰时段'
      )
    }
  })

  ipcMain.handle('mute:toggle', () => {
    state.muted = !state.muted
    ctx.getDb()?.setSetting('muted', state.muted ? '1' : '0')
    ctx.showToast(state.muted ? '已静音提醒音效' : '已开启柔和双音提示')
  })

  ipcMain.handle('side:set', (_e, open: boolean) => ctx.setSideOpen(open))
  ipcMain.handle('main:open', (_e, page?: string) => ctx.openMain(page))
  ipcMain.handle('main:minimize', () => ctx.getWindows()?.main.minimize())
  ipcMain.handle('main:toggle-maximize', () => {
    const win = ctx.getWindows()?.main
    if (!win || win.isDestroyed()) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.handle('main:hide', () => ctx.getWindows()?.main.hide())

  ipcMain.handle('capture:hide', (_e, draft?: string) => {
    if (typeof draft === 'string') state.captureDraft = draft
    ctx.getWindows()?.capture.hide()
    ctx.broadcast()
  })
  ipcMain.handle('capture:toggle', () => ctx.toggleCapture())
  ipcMain.handle('capture:draft', (_e, draft: string) => {
    state.captureDraft = draft
  })

  ipcMain.handle('capture:paste-image', (): CaptureImageDraft | null => {
    const dataPaths = ctx.getDataPaths()
    if (!dataPaths) return null
    const img = clipboard.readImage()
    if (img.isEmpty()) return null
    const fileName = saveAttachmentPng(dataPaths.attachmentsDir, img.toPNG())
    const draft: CaptureImageDraft = { fileName, url: ctx.toAssetUrl(fileName) }
    state.captureDraftImage = draft
    ctx.broadcast()
    return draft
  })

  ipcMain.handle('capture:clear-image', () => {
    state.captureDraftImage = null
    ctx.broadcast()
  })

  ipcMain.handle('attachment:paste-clipboard', (): CaptureImageDraft | null => {
    const dataPaths = ctx.getDataPaths()
    if (!dataPaths) return null
    const img = clipboard.readImage()
    if (img.isEmpty()) return null
    const fileName = saveAttachmentPng(dataPaths.attachmentsDir, img.toPNG())
    return { fileName, url: ctx.toAssetUrl(fileName) }
  })

  ipcMain.handle('attachment:pick-image', async (): Promise<CaptureImageDraft | null> => {
    const dataPaths = ctx.getDataPaths()
    if (!dataPaths) return null
    const win = ctx.getWindows()?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择图片',
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    try {
      const fileName = saveAttachmentFromFile(dataPaths.attachmentsDir, result.filePaths[0])
      return { fileName, url: ctx.toAssetUrl(fileName) }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      ctx.showToast(`添加图片失败：${msg}`)
      return null
    }
  })

  ipcMain.handle(
    'capture:submit',
    (
      _e,
      payload: { text: string; mode: 'task' | 'spark'; imageFileName?: string | null; urgent?: boolean }
    ) => {
      const db = ctx.getDb()
      if (!db) return
      const clean = payload.text.trim()
      const imgFile = payload.imageFileName ?? state.captureDraftImage?.fileName ?? null
      if (!clean && !imgFile) return

      const parsed = parseCaptureInput(clean, new Date(), state.dayBoundaryHour)
      const isUrgent = Boolean(payload.urgent || parsed.urgent)
      if (payload.mode === 'task' && (clean || imgFile)) {
        const title = clean ? parsed.title : '（图片计划）'
        db.createTask({
          title,
          kind: parsed.kind,
          workDate: parsed.workDate,
          startTime: parsed.startTime,
          endTime: parsed.endTime,
          repeatRule: parsed.repeatRule,
          urgent: isUrgent,
          imagePath: imgFile
        })
        if (parsed.repeatRule !== 'none') {
          db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
        }
        ctx.syncStateFromDb()
        ctx.showToast(
          isUrgent
            ? `已加入紧急计划：${title}`
            : imgFile
              ? `已加入带图计划：${title}`
              : `已加入计划：${title}`
        )
      } else {
        db.createNote({
          content: clean || '（截图闪念）',
          url: parsed.url,
          imagePath: imgFile
        })
        ctx.syncStateFromDb()
        ctx.rewardPetForAction(1, 3, 'noteSaved', '零食 +1')
        ctx.showToast(imgFile ? '已接住带截图的拾光闪念' : '已接住一条拾光闪念')
      }

      state.captureDraft = ''
      state.captureDraftImage = null
      ctx.getWindows()?.capture.hide()
      ctx.broadcast()
    }
  )

  ipcMain.on('bubble:ignore-mouse', (_e, ignore: boolean) => {
    ctx.applyBubbleIgnoreMouse(ignore)
  })

  ipcMain.on('bubble:hover-change', (_e, source: 'orb' | 'card', hovered: boolean) => {
    if (source === 'orb') ctx.setOrbHovered(hovered)
    else ctx.setCardHovered(hovered)

    if (hovered) {
      if (ctx.getBubbleDragging() || ctx.getPetDragging() || ctx.getActivePopup() === 'menu') return
      const hideTimer = ctx.getBubbleCardHideTimer()
      if (hideTimer) {
        clearTimeout(hideTimer)
        ctx.setBubbleCardHideTimer(null)
      }
      const windows = ctx.getWindows()
      if (
        source === 'orb' &&
        !state.sideOpen &&
        windows &&
        !windows.bubbleCard.isDestroyed() &&
        !windows.bubbleCard.isVisible()
      ) {
        const prevOpen = ctx.getBubbleCardOpenTimer()
        if (prevOpen) clearTimeout(prevOpen)
        ctx.setBubbleCardOpenTimer(
          setTimeout(() => {
            ctx.setBubbleCardOpenTimer(null)
            const curWin = ctx.getWindows()
            if (
              ctx.getOrbHovered() &&
              !ctx.getBubbleDragging() &&
              !state.sideOpen &&
              curWin &&
              !curWin.bubbleCard.isDestroyed()
            ) {
              ctx.hidePetSpeechImmediate()
              const anchor = ctx.getActiveAnchor()
              positionBubbleCard(curWin.bubbleCard, anchor.win, anchor.dock, anchor.size, anchor.pad)
              curWin.bubbleCard.showInactive()
              refreshWindowMaterialNow(curWin.bubbleCard, state.material, true)
              curWin.bubbleCard.webContents.invalidate()
              ctx.setActivePopup('card')
              state.bubbleExpanded = true
              ctx.broadcast()
            }
          }, BUBBLE_OPEN_DELAY_MS)
        )
      }
      return
    }

    const openTimer = ctx.getBubbleCardOpenTimer()
    if (source === 'orb' && openTimer) {
      clearTimeout(openTimer)
      ctx.setBubbleCardOpenTimer(null)
    }
    if (!ctx.getOrbHovered() && !ctx.getCardHovered() && !ctx.getPetHovered()) {
      const prevHide = ctx.getBubbleCardHideTimer()
      if (prevHide) clearTimeout(prevHide)
      ctx.setBubbleCardHideTimer(
        setTimeout(() => {
          ctx.setBubbleCardHideTimer(null)
          if (state.widgetMode === 'bubble' && ctx.hasActiveUrgentAlert()) return
          const curWin = ctx.getWindows()
          if (
            !ctx.getOrbHovered() &&
            !ctx.getCardHovered() &&
            !ctx.getPetHovered() &&
            curWin &&
            !curWin.bubbleCard.isDestroyed()
          ) {
            curWin.bubbleCard.hide()
            if (ctx.getActivePopup() === 'card') ctx.setActivePopup('none')
            state.bubbleExpanded = false
            ctx.syncPetTimers()
            ctx.broadcast()
          }
        }, BUBBLE_HIDE_DELAY_MS)
      )
    }
  })

  ipcMain.on('bubble:drag-start', () => {
    const windows = ctx.getWindows()
    if (!windows || windows.bubble.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const [wx, wy] = windows.bubble.getPosition()
    ctx.setBubbleDragging(true)
    ctx.setBubbleDragMoved(false)
    bubbleDragStartCursorX = cur.x
    bubbleDragStartCursorY = cur.y
    bubbleDragStartWinX = wx
    bubbleDragStartWinY = wy
    ctx.applyBubbleIgnoreMouse(false)
  })

  ipcMain.on('bubble:drag-move', () => {
    const windows = ctx.getWindows()
    if (!ctx.getBubbleDragging() || !windows || windows.bubble.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const dx = cur.x - bubbleDragStartCursorX
    const dy = cur.y - bubbleDragStartCursorY
    if (!ctx.getBubbleDragMoved() && Math.hypot(dx, dy) < 5) return
    if (!ctx.getBubbleDragMoved()) {
      ctx.setBubbleDragMoved(true)
      state.bubbleDragging = true
      ctx.hideBubbleCardImmediate()
      ctx.broadcast()
    }
    const dragBounds = getVirtualDragBounds(cur)
    const next = clampBubbleRect(
      bubbleDragStartWinX + dx,
      bubbleDragStartWinY + dy,
      BUBBLE_WIN_SIZE,
      BUBBLE_WIN_SIZE,
      dragBounds
    )
    setBubbleBounds(windows.bubble, next.x, next.y)
  })

  ipcMain.on('bubble:drag-end', () => {
    if (!ctx.getBubbleDragging()) return
    ctx.setBubbleDragging(false)
    state.bubbleDragging = false
    const windows = ctx.getWindows()
    if (ctx.getBubbleDragMoved() && windows && !windows.bubble.isDestroyed()) {
      const [curX, curY] = windows.bubble.getPosition()
      const snapped = snapBubbleToDisplay(curX, curY)
      setBubbleBounds(windows.bubble, snapped.x, snapped.y)
      ctx.setSavedBubblePos(snapped)
      state.bubbleDock = snapped.dock
      ctx.getDb()?.setSetting('bubblePos', JSON.stringify(snapped))
    }
    ctx.setBubbleDragMoved(false)
    ctx.broadcast()
  })

  ipcMain.handle('pet:set-widget-mode', (_e, mode: WidgetMode) => {
    if (mode !== 'bubble' && mode !== 'pet') return
    ctx.switchWidgetMode(mode)
  })

  ipcMain.handle('pet:set-scale', (_e, scale: PetScale) => {
    if (scale !== 'sm' && scale !== 'md' && scale !== 'lg') return
    if (state.petScale === scale) return
    state.petScale = scale
    ctx.getDb()?.setSetting('petScale', scale)
    const windows = ctx.getWindows()
    if (windows) {
      const oldWin = windows.pet
      let prevPos = ctx.getSavedPetPos()
      if (!oldWin.isDestroyed()) {
        const [ox, oy] = oldWin.getPosition()
        prevPos = { x: ox, y: oy, dock: state.petDock }
      }
      ctx.hidePetPopupsImmediate()
      ctx.hideBubbleCardImmediate()
      const allowDock = ctx.skinHasPeekSprites()
      const nextWinSize = getPetWinSize(scale)
      const snapped = prevPos ? snapPetToDisplay(prevPos.x, prevPos.y, nextWinSize, allowDock) : null
      const nextWin = createPetWindow(
        ctx.preloadPath,
        scale,
        snapped ? { x: snapped.x, y: snapped.y, dock: snapped.dock } : null,
        state.widgetMode === 'pet' && !ctx.isPetHiddenByFullscreen() && !ctx.isPetHiddenByLock(),
        allowDock
      )
      windows.pet = nextWin
      ctx.resetPetIgnoreMouseCache()
      if (!oldWin.isDestroyed()) oldWin.destroy()
      const [nx, ny] = nextWin.getPosition()
      const finalSnap = snapPetToDisplay(nx, ny, nextWinSize, allowDock)
      const saved = { x: finalSnap.x, y: finalSnap.y, dock: finalSnap.dock }
      ctx.setSavedPetPos(saved)
      state.petDock = finalSnap.dock
      state.petOnTaskbar = finalSnap.onTaskbar
      state.petPose = ctx.computeRestingPetPose()
      ctx.getDb()?.setSetting('petPos', JSON.stringify(saved))
    }
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:set-skin', (_e, skinId: string) => {
    const found = ctx.getLoadedPetSkins().find((s) => s.summary.id === skinId)
    if (!found) return
    state.petSkinId = skinId
    ctx.getDb()?.setSetting('petSkinId', skinId)
    if (!ctx.skinHasPeekSprites(found) && state.petDock !== 'free') {
      state.petDock = 'free'
      const saved = ctx.getSavedPetPos()
      if (saved) {
        ctx.setSavedPetPos({ ...saved, dock: 'free' })
        ctx.persistPetPos()
      }
    }
    state.petPose = ctx.computeRestingPetPose()
    ctx.showToast(`已切换皮肤：${found.summary.name}`)
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle(
    'pet:set-prefs',
    (
      _e,
      payload: {
        patrolEnabled?: boolean
        chatterEnabled?: boolean
        contextAwareEnabled?: boolean
      }
    ) => {
      const db = ctx.getDb()
      if (typeof payload.patrolEnabled === 'boolean') {
        state.petPatrolEnabled = payload.patrolEnabled
        db?.setSetting('petPatrolEnabled', payload.patrolEnabled ? '1' : '0')
      }
      if (typeof payload.chatterEnabled === 'boolean') {
        state.petChatterEnabled = payload.chatterEnabled
        db?.setSetting('petChatterEnabled', payload.chatterEnabled ? '1' : '0')
      }
      if (typeof payload.contextAwareEnabled === 'boolean') {
        state.petContextAwareEnabled = payload.contextAwareEnabled
        db?.setSetting('petContextAwareEnabled', payload.contextAwareEnabled ? '1' : '0')
        if (!payload.contextAwareEnabled) {
          state.petContextScene = 'normal'
          state.petPose = ctx.computeRestingPetPose()
        }
      }
      ctx.syncWinWatcher()
      ctx.syncPetTimers()
      ctx.refreshTrayMenu()
      ctx.broadcast()
    }
  )

  ipcMain.handle('pet:reload-skins', () => {
    ctx.reloadPetSkinsInternal()
    ctx.showToast(`已加载 ${state.petSkins.length} 款桌宠皮肤`)
    ctx.broadcast()
    return state.petSkins
  })

  ipcMain.on('pet:ignore-mouse', (_e, ignore: boolean) => {
    ctx.applyPetIgnoreMouse(ignore)
  })

  ipcMain.on('pet:hover-change', (_e, hovered: boolean) => {
    ctx.setPetHovered(hovered)
    ctx.syncPetTimers()
    if (hovered) {
      if (ctx.getPetDragging() || ctx.getActivePopup() === 'menu') return
      const hideTimer = ctx.getBubbleCardHideTimer()
      if (hideTimer) {
        clearTimeout(hideTimer)
        ctx.setBubbleCardHideTimer(null)
      }
      const windows = ctx.getWindows()
      if (
        !state.sideOpen &&
        windows &&
        !windows.bubbleCard.isDestroyed() &&
        !windows.bubbleCard.isVisible()
      ) {
        const prevOpen = ctx.getBubbleCardOpenTimer()
        if (prevOpen) clearTimeout(prevOpen)
        ctx.setBubbleCardOpenTimer(
          setTimeout(() => {
            ctx.setBubbleCardOpenTimer(null)
            const curWin = ctx.getWindows()
            if (
              ctx.getPetHovered() &&
              !ctx.getPetDragging() &&
              ctx.getActivePopup() !== 'menu' &&
              !state.sideOpen &&
              curWin &&
              !curWin.bubbleCard.isDestroyed()
            ) {
              ctx.hidePetSpeechImmediate()
              const anchor = ctx.getActiveAnchor()
              positionBubbleCard(curWin.bubbleCard, anchor.win, anchor.dock, anchor.size, anchor.pad)
              curWin.bubbleCard.showInactive()
              refreshWindowMaterialNow(curWin.bubbleCard, state.material, true)
              curWin.bubbleCard.webContents.invalidate()
              ctx.setActivePopup('card')
              state.bubbleExpanded = true
              ctx.syncPetTimers()
              ctx.broadcast()
            }
          }, PET_HOVER_OPEN_DELAY_MS)
        )
      }
      return
    }

    const openTimer = ctx.getBubbleCardOpenTimer()
    if (openTimer) {
      clearTimeout(openTimer)
      ctx.setBubbleCardOpenTimer(null)
    }
    if (!ctx.getCardHovered() && !ctx.getOrbHovered() && !ctx.getPetHovered()) {
      const prevHide = ctx.getBubbleCardHideTimer()
      if (prevHide) clearTimeout(prevHide)
      ctx.setBubbleCardHideTimer(
        setTimeout(() => {
          ctx.setBubbleCardHideTimer(null)
          const curWin = ctx.getWindows()
          if (
            !ctx.getCardHovered() &&
            !ctx.getOrbHovered() &&
            !ctx.getPetHovered() &&
            curWin &&
            !curWin.bubbleCard.isDestroyed()
          ) {
            curWin.bubbleCard.hide()
            if (ctx.getActivePopup() === 'card') ctx.setActivePopup('none')
            state.bubbleExpanded = false
            ctx.syncPetTimers()
            ctx.broadcast()
          }
        }, BUBBLE_HIDE_DELAY_MS)
      )
    }
  })

  ipcMain.on('pet:drag-start', () => {
    const windows = ctx.getWindows()
    if (!windows || windows.pet.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const [wx, wy] = windows.pet.getPosition()
    ctx.setPetDragging(true)
    ctx.setPetDragMoved(false)
    petDragStartCursorX = cur.x
    petDragStartCursorY = cur.y
    petDragStartWinX = wx
    petDragStartWinY = wy
    const openTimer = ctx.getBubbleCardOpenTimer()
    if (openTimer) {
      clearTimeout(openTimer)
      ctx.setBubbleCardOpenTimer(null)
    }
    ctx.hidePetMenuImmediate()
    ctx.applyPetIgnoreMouse(false)
    ctx.syncPetTimers()
  })

  ipcMain.on('pet:drag-move', () => {
    const windows = ctx.getWindows()
    if (!ctx.getPetDragging() || !windows || windows.pet.isDestroyed()) return
    const cur = screen.getCursorScreenPoint()
    const dx = cur.x - petDragStartCursorX
    const dy = cur.y - petDragStartCursorY
    if (!ctx.getPetDragMoved() && Math.hypot(dx, dy) < 5) return
    if (!ctx.getPetDragMoved()) {
      ctx.setPetDragMoved(true)
      state.petDragging = true
      state.petPose = 'drag'
      ctx.hideBubbleCardImmediate()
      ctx.hidePetPopupsImmediate()
      ctx.broadcast()
    }
    const winSize = getPetWinSize(state.petScale)
    const dragBounds = getVirtualDragBounds(cur)
    const next = clampBubbleRect(
      petDragStartWinX + dx,
      petDragStartWinY + dy,
      winSize,
      winSize,
      dragBounds,
      PET_PAD
    )
    setPetBounds(windows.pet, next.x, next.y, winSize)
  })

  ipcMain.on('pet:drag-end', () => {
    if (!ctx.getPetDragging()) return
    ctx.setPetDragging(false)
    state.petDragging = false
    const windows = ctx.getWindows()
    if (ctx.getPetDragMoved() && windows && !windows.pet.isDestroyed()) {
      const winSize = getPetWinSize(state.petScale)
      const [curX, curY] = windows.pet.getPosition()
      const snapped = snapPetToDisplay(curX, curY, winSize, ctx.skinHasPeekSprites())
      if (snapped.x !== curX || snapped.y !== curY) {
        setPetBounds(windows.pet, snapped.x, snapped.y, winSize)
      }
      const saved = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      ctx.setSavedPetPos(saved)
      state.petDock = snapped.dock
      state.petOnTaskbar = snapped.onTaskbar
      ctx.getDb()?.setSetting('petPos', JSON.stringify(saved))
      if (snapped.dock === 'left' || snapped.dock === 'right') {
        state.petFacing = snapped.dock === 'left' ? 'right' : 'left'
      }
      state.petPose = ctx.computeRestingPetPose()
    } else if (!ctx.getPetPoseResetTimer()) {
      state.petPose = ctx.computeRestingPetPose()
    }
    ctx.setPetDragMoved(false)
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:interact', (_e, zone: 'head' | 'body') => {
    ctx.performPetInteract(zone)
  })

  ipcMain.handle('pet:feed', () => {
    ctx.performPetFeed()
  })

  ipcMain.on('pet:open-menu', () => {
    const windows = ctx.getWindows()
    if (!windows || windows.petMenu.isDestroyed()) return
    ctx.hideBubbleCardImmediate()
    ctx.hidePetSpeechImmediate()
    ctx.setActivePopup('menu')
    ctx.syncPetTimers()
    const cursor = screen.getCursorScreenPoint()
    positionPetMenu(windows.petMenu, cursor)
    windows.petMenu.show()
    windows.petMenu.moveTop()
    windows.petMenu.focus()
    ctx.broadcast()
  })

  ipcMain.on('pet:close-menu', () => {
    ctx.hidePetMenuImmediate()
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:dismiss-speech', (_e, muteToday?: boolean, keepAlert?: boolean) => {
    const alertId = state.petSpeech?.kind === 'alert' ? state.petSpeech.alertId : undefined
    ctx.hidePetSpeechImmediate()
    if (alertId && !keepAlert) {
      const target = state.alerts.find((a) => a.id === alertId)
      if (
        muteToday &&
        target &&
        (target.allDayScope === 'single' || target.allDayScope === 'summary')
      ) {
        ctx.muteAllDayAlertToday(target)
      }
      state.alerts = state.alerts.filter((a) => a.id !== alertId)
    }
    if (!keepAlert) {
      ctx.cleanupAfterAlertResolved()
      ctx.presentNextPetAlert()
    } else {
      state.petPose = ctx.computeRestingPetPose()
    }
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:speech-action', () => {
    const speech = state.petSpeech
    if (!speech || speech.kind !== 'alert' || !speech.alertId) {
      ctx.hidePetSpeechImmediate()
      ctx.broadcast()
      return
    }
    const alertId = speech.alertId
    ctx.hidePetSpeechImmediate()
    const idx = state.alerts.findIndex((a) => a.id === alertId)
    if (idx === -1) {
      ctx.cleanupAfterAlertResolved()
      ctx.presentNextPetAlert()
      ctx.syncPetTimers()
      ctx.broadcast()
      return
    }
    const [item] = state.alerts.splice(idx, 1)
    const db = ctx.getDb()
    if (item.isSummary) {
      ctx.openMain('schedule')
    } else if (item.kind === 'quota') {
      ctx.openMain('settings')
    } else if (item.kind === 'anime') {
      const bgmSubjectId = item.animeId && db ? db.getAnimeById(item.animeId)?.bgmSubjectId : null
      void ctx.openKazumi(item.title, bgmSubjectId)
      ctx.rewardPetForAction(2, 6, 'animeWatch', '白米饭 +2')
    } else if (item.taskId && db) {
      const res = db.toggleTask(item.taskId)
      ctx.syncStateFromDb()
      if (res?.task.status === 'done') {
        ctx.rewardPetForAction(1, 4, 'taskDone', '白米饭 +1')
        ctx.showToast(
          res.spawnedTask
            ? `已完成「${res.task.title}」，已生成下期任务`
            : `已完成「${res.task.title}」`,
          {
            kind: 'uncomplete-task',
            id: res.task.id,
            spawnedTaskId: res.spawnedTask?.id ?? null
          }
        )
      }
    }
    ctx.cleanupAfterAlertResolved()
    ctx.presentNextPetAlert()
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:snap-taskbar', () => {
    const windows = ctx.getWindows()
    if (!windows || windows.pet.isDestroyed()) return
    const winSize = getPetWinSize(state.petScale)
    const [px, py] = windows.pet.getPosition()
    const { workArea } = screen.getDisplayNearestPoint({
      x: px + winSize / 2,
      y: py + winSize / 2
    })
    const taskbarY = workArea.y + workArea.height - winSize + PET_PAD - 2
    const nextX = Math.max(
      workArea.x - PET_PAD + 4,
      Math.min(workArea.x + workArea.width - winSize + PET_PAD - 4, px)
    )
    setPetBounds(windows.pet, nextX, taskbarY, winSize)
    const saved = { x: nextX, y: taskbarY, dock: 'free' as const }
    ctx.setSavedPetPos(saved)
    state.petDock = 'free'
    state.petOnTaskbar = true
    state.petPatrolEnabled = true
    ctx.getDb()?.setSetting('petPatrolEnabled', '1')
    ctx.getDb()?.setSetting('petPos', JSON.stringify(saved))
    state.petPose = ctx.canPatrolNow() ? 'walk' : ctx.computeRestingPetPose()
    ctx.hidePetMenuImmediate()
    ctx.syncPetTimers()
    ctx.broadcast()
  })

  ipcMain.handle('pet:toggle-dock', () => {
    const windows = ctx.getWindows()
    if (!windows || windows.pet.isDestroyed()) return
    if (!ctx.skinHasPeekSprites()) return
    const winSize = getPetWinSize(state.petScale)
    const [px, py] = windows.pet.getPosition()
    const display = screen.getDisplayNearestPoint({
      x: px + winSize / 2,
      y: py + winSize / 2
    })
    const { workArea } = display
    let saved = ctx.getSavedPetPos()
    if (state.petDock === 'left' || state.petDock === 'right') {
      const centerX = Math.round(workArea.x + workArea.width - winSize - 72)
      const nextX = state.petDock === 'left' ? workArea.x + 24 : centerX
      setPetBounds(windows.pet, nextX, py, winSize)
      saved = { x: nextX, y: py, dock: 'free' }
      ctx.setSavedPetPos(saved)
      state.petDock = 'free'
      state.petOnTaskbar = workArea.y + workArea.height - winSize + PET_PAD - 2 - py <= 48
    } else {
      const allBounds = screen.getAllDisplays().map((d) => d.bounds)
      const targetDisplay = allBounds.reduce((best, cur) =>
        cur.x + cur.width > best.x + best.width ? cur : best
      )
      const rightX = targetDisplay.x + targetDisplay.width - winSize + PET_PAD
      const clampedY = Math.max(
        workArea.y - PET_PAD,
        Math.min(workArea.y + workArea.height - winSize + PET_PAD, py)
      )
      const snapped = snapPetToDisplay(rightX, clampedY, winSize, ctx.skinHasPeekSprites())
      setPetBounds(windows.pet, snapped.x, snapped.y, winSize)
      saved = { x: snapped.x, y: snapped.y, dock: snapped.dock }
      ctx.setSavedPetPos(saved)
      state.petDock = snapped.dock
      state.petOnTaskbar = false
    }
    ctx.getDb()?.setSetting('petPos', JSON.stringify(saved))
    state.petPose = ctx.computeRestingPetPose()
    ctx.hidePetMenuImmediate()
    ctx.syncPetTimers()
    ctx.broadcast()
  })
}
