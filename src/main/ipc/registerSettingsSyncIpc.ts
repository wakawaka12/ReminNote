import { existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, ipcMain, shell } from 'electron'
import {
  configurePublicEndpoints,
  getPublicEndpoints,
  normalizeHttpBaseUrl,
  resetPublicEndpoints,
  type PublicEndpointsConfig
} from '../../shared/endpoints'
import {
  encodeSyncPairingCode,
  encodeWebDavPairingCode,
  normalizeSyncServerUrl
} from '../../shared/sync'
import { detectAgyCliPath, isAgyCliAvailable } from '../agyQuota'
import { runDailyBackup } from '../backup'
import { resolveBangumiWebUrl } from '../bangumi'
import { queryFullscreenState } from '../fullscreen'
import { detectKazumiPath, isKazumiPathAvailable } from '../kazumi'
import { encryptSecret } from '../secretStore'
import type { MainIpcContext } from './types'

function isMainSender(ctx: MainIpcContext, e: Electron.IpcMainInvokeEvent): boolean {
  const mainWc = ctx.getWindows()?.main.webContents
  return Boolean(mainWc && !mainWc.isDestroyed() && e.sender === mainWc)
}

export function registerSettingsSyncIpc(ctx: MainIpcContext): void {
  const { state } = ctx

  ipcMain.handle('kazumi:pick', async (e) => {
    if (!isMainSender(ctx, e)) return null
    const win = ctx.getWindows()?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择 Kazumi 可执行文件',
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    state.kazumiPath = picked
    ctx.getDb()?.setSetting('kazumiPath', picked)
    ctx.showToast('已更新 Kazumi 路径')
    return picked
  })

  ipcMain.handle('backup:run', (e) => {
    if (!isMainSender(ctx, e)) return state.backupInfo
    const db = ctx.getDb()
    const dataPaths = ctx.getDataPaths()
    if (!db || !dataPaths) return state.backupInfo
    try {
      state.backupInfo = runDailyBackup(db, dataPaths.backupsDir, new Date(), 14, true)
      ctx.showToast(`备份完成：${state.backupInfo.lastBackupFile ?? ''}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      ctx.showToast(`备份失败：${msg}`)
    }
    return state.backupInfo
  })

  ipcMain.handle('kazumi:detect', () => {
    const detected = detectKazumiPath()
    const available = isKazumiPathAvailable(detected)
    state.kazumiPath = available ? detected : ''
    if (available) {
      ctx.getDb()?.setSetting('kazumiPath', detected)
      ctx.showToast(
        detected.startsWith('msix:')
          ? '已自动识别 Windows 商店版 Kazumi'
          : `已识别 Kazumi：${detected}`
      )
    } else {
      ctx.getDb()?.setSetting('kazumiPath', '')
      ctx.showToast('未检测到 Kazumi（看番将打开网页）')
    }
    ctx.broadcast()
    return state.kazumiPath
  })

  ipcMain.handle('kazumi:clear', () => {
    state.kazumiPath = ''
    ctx.getDb()?.setSetting('kazumiPath', '')
    ctx.showToast('已清空外部播放器')
    ctx.broadcast()
  })

  ipcMain.handle('endpoints:get', () => ({ ...getPublicEndpoints() }))

  ipcMain.handle('endpoints:save', (e, payload: Partial<PublicEndpointsConfig>) => {
    if (!isMainSender(ctx, e)) return getPublicEndpoints()
    const dataPaths = ctx.getDataPaths()
    if (!dataPaths) return getPublicEndpoints()
    const clean: PublicEndpointsConfig = {
      bangumiApiProxyBase: normalizeHttpBaseUrl(payload.bangumiApiProxyBase),
      bangumiWebProxyBase: normalizeHttpBaseUrl(payload.bangumiWebProxyBase),
      bangumiImgProxyPrefix: normalizeHttpBaseUrl(payload.bangumiImgProxyPrefix),
      bangumiScheduleMapUrl: normalizeHttpBaseUrl(payload.bangumiScheduleMapUrl)
    }
    const endpointsPath = join(dataPaths.rootDir, 'endpoints.json')
    const hasAny = Boolean(
      clean.bangumiApiProxyBase ||
        clean.bangumiWebProxyBase ||
        clean.bangumiImgProxyPrefix ||
        clean.bangumiScheduleMapUrl
    )
    if (hasAny) {
      writeFileSync(endpointsPath, JSON.stringify(clean, null, 2), 'utf8')
      configurePublicEndpoints(clean)
      ctx.showToast('已保存自定义反代')
    } else {
      if (existsSync(endpointsPath)) unlinkSync(endpointsPath)
      resetPublicEndpoints()
      ctx.showToast('已恢复官方直连')
    }
    ctx.broadcast()
    return { ...getPublicEndpoints() }
  })

  ipcMain.handle('kazumi:open', (_e, title?: string, bgmSubjectId?: number | null) =>
    ctx.openKazumi(title, bgmSubjectId)
  )

  ipcMain.handle('agy:refresh', async () => ctx.refreshAgyQuota('manual'))

  ipcMain.handle(
    'agy:set-prefs',
    (
      _e,
      payload: {
        enabled?: boolean
        lowThresholdPct?: number
        notifyLow?: boolean
        notifyReset?: boolean
        notifyUrgent?: boolean
      }
    ) => {
      const db = ctx.getDb()
      const wasEnabled = state.agyQuota.enabled
      if (typeof payload.enabled === 'boolean') {
        state.agyQuota.enabled = payload.enabled
        db?.setSetting('agyQuotaEnabled', payload.enabled ? '1' : '0')
      }
      if (
        payload.lowThresholdPct === 10 ||
        payload.lowThresholdPct === 20 ||
        payload.lowThresholdPct === 30
      ) {
        state.agyQuota.lowThresholdPct = payload.lowThresholdPct
        db?.setSetting('agyLowThresholdPct', String(payload.lowThresholdPct))
      }
      if (typeof payload.notifyLow === 'boolean') {
        state.agyQuota.notifyLow = payload.notifyLow
        db?.setSetting('agyNotifyLow', payload.notifyLow ? '1' : '0')
      }
      if (typeof payload.notifyReset === 'boolean') {
        state.agyQuota.notifyReset = payload.notifyReset
        db?.setSetting('agyNotifyReset', payload.notifyReset ? '1' : '0')
      }
      if (typeof payload.notifyUrgent === 'boolean') {
        state.agyQuota.notifyUrgent = payload.notifyUrgent
        db?.setSetting('agyNotifyUrgent', payload.notifyUrgent ? '1' : '0')
      }
      ctx.syncAgyQuotaWatcher()
      if (!wasEnabled && state.agyQuota.enabled) {
        void ctx.tickAgyQuotaWatcher()
      }
      ctx.broadcast()
      return state.agyQuota
    }
  )

  ipcMain.handle('agy:pick-cli', async (e) => {
    if (!isMainSender(ctx, e)) return null
    const win = ctx.getWindows()?.main
    const opts: Electron.OpenDialogOptions = {
      title: '选择 agy 可执行文件',
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    state.agyQuota.cliPath = picked
    state.agyQuota.cliAvailable = isAgyCliAvailable(picked)
    state.agyQuota.lastError = state.agyQuota.cliAvailable ? null : '所选文件不可用'
    ctx.getDb()?.setSetting('agyCliPath', picked)
    ctx.showToast('已更新 agy CLI 路径')
    ctx.broadcast()
    return picked
  })

  ipcMain.handle('agy:detect-cli', () => {
    const detected = detectAgyCliPath()
    const available = isAgyCliAvailable(detected)
    state.agyQuota.cliPath = detected
    state.agyQuota.cliAvailable = available
    state.agyQuota.lastError = available ? null : '未检测到本机 agy.exe，请手动选择'
    if (available) {
      ctx.getDb()?.setSetting('agyCliPath', detected)
      ctx.showToast(`已识别 agy CLI：${detected}`)
    } else {
      ctx.showToast('未检测到本机 agy.exe，请手动选择')
    }
    ctx.broadcast()
    return detected
  })

  ipcMain.handle(
    'folder:open',
    async (e, kind: 'data' | 'notes' | 'attachments' | 'backups' | 'pets') => {
      if (!isMainSender(ctx, e)) return
      const dataPaths = ctx.getDataPaths()
      if (!dataPaths) return
      const target =
        kind === 'notes'
          ? dataPaths.notesDir
          : kind === 'attachments'
            ? dataPaths.attachmentsDir
            : kind === 'backups'
              ? dataPaths.backupsDir
              : kind === 'pets'
                ? dataPaths.petsDir
                : dataPaths.rootDir
      const err = await shell.openPath(target)
      if (err) ctx.showToast(`打开目录失败：${err}`)
    }
  )

  ipcMain.handle('url:open', async (_e, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        await shell.openExternal(parsed.href)
      }
    } catch {
      ctx.showToast('链接格式无效')
    }
  })

  ipcMain.handle('bangumi:open-web', async (_e, rawPath?: string) => {
    try {
      const resolved = await resolveBangumiWebUrl(rawPath)
      await shell.openExternal(resolved.url)
      if (resolved.viaProxy) {
        ctx.showToast('Bangumi 官方暂不可达，已切换自建反代打开')
      }
    } catch {
      ctx.showToast('打开 Bangumi 链接失败')
    }
  })

  ipcMain.handle('system:open-transparency-settings', async () => {
    try {
      await shell.openExternal('ms-settings:colors')
    } catch {
      ctx.showToast('无法打开 Windows 颜色设置，请手动前往 设置 → 个性化 → 颜色')
    }
  })

  ipcMain.handle('system:set-auto-launch', (e, enabled: boolean) => {
    if (!isMainSender(ctx, e)) return
    if (!app.isPackaged) {
      state.autoLaunch = false
      ctx.showToast('开机自启仅在打包后的 ReminNote.exe 中生效')
      ctx.broadcast()
      return
    }
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) })
    state.autoLaunch = Boolean(enabled)
    ctx.showToast(state.autoLaunch ? '已开启开机自动启动' : '已关闭开机自动启动')
    ctx.broadcast()
  })

  ipcMain.handle('fullscreen:check', async () => {
    const info = await queryFullscreenState()
    state.lastFullscreen = info
    ctx.broadcast()
    return info
  })

  ipcMain.handle('bridge:set-config', async (e, payload: { enabled?: boolean; port?: number }) => {
    if (!isMainSender(ctx, e)) return ctx.buildRedactedState().localBridge
    const db = ctx.getDb()
    if (typeof payload.enabled === 'boolean') {
      state.localBridge.enabled = payload.enabled
      db?.setSetting('localBridgeEnabled', payload.enabled ? '1' : '0')
    }
    if (
      typeof payload.port === 'number' &&
      Number.isInteger(payload.port) &&
      payload.port >= 1024 &&
      payload.port <= 65535
    ) {
      state.localBridge.port = payload.port
      db?.setSetting('localBridgePort', String(payload.port))
    }
    if (state.localBridge.enabled && !state.localBridge.token) {
      state.localBridge.token = ctx.generateLocalBridgeToken()
      db?.setSetting('localBridgeToken', encryptSecret(state.localBridge.token))
    }
    await ctx.syncLocalBridgeState()
    ctx.showToast(
      state.localBridge.error
        ? `本地联动接口启动失败：${state.localBridge.error}`
        : state.localBridge.enabled
          ? `本地联动接口已开启（127.0.0.1:${state.localBridge.port}）`
          : '本地联动接口已关闭'
    )
    return state.localBridge
  })

  ipcMain.handle('bridge:regenerate-token', async (e) => {
    if (!isMainSender(ctx, e)) return ctx.buildRedactedState().localBridge
    state.localBridge.token = ctx.generateLocalBridgeToken()
    ctx.getDb()?.setSetting('localBridgeToken', encryptSecret(state.localBridge.token))
    await ctx.syncLocalBridgeState()
    ctx.showToast('本地接口 Token 已重新生成，请同步更新外部客户端')
    return state.localBridge
  })

  ipcMain.handle(
    'sync:set-config',
    async (
      e,
      payload: {
        enabled?: boolean
        mode?: 'webdav' | 'server'
        serverUrl?: string
        token?: string
        webdavUrl?: string
        webdavUsername?: string
        webdavPassword?: string
      }
    ) => {
      if (!isMainSender(ctx, e)) return ctx.buildRedactedState().cloudSync
      const db = ctx.getDb()
      if (payload.mode === 'webdav' || payload.mode === 'server') {
        state.cloudSync.mode = payload.mode
        db?.setSetting('cloudSyncMode', payload.mode)
      }
      if (typeof payload.enabled === 'boolean') {
        state.cloudSync.enabled = payload.enabled
        db?.setSetting('cloudSyncEnabled', payload.enabled ? '1' : '0')
      }
      if (typeof payload.serverUrl === 'string') {
        const rawUrl = payload.serverUrl.trim()
        const normalized = normalizeSyncServerUrl(rawUrl)
        if (normalized || !rawUrl) {
          state.cloudSync.serverUrl = normalized
          db?.setSetting('cloudSyncUrl', normalized)
        } else {
          ctx.showToast('同步地址无效（公网需使用 https://）')
          return state.cloudSync
        }
      }
      if (typeof payload.token === 'string') {
        const trimmed = payload.token.trim()
        state.cloudSync.token = trimmed
        db?.setSetting('cloudSyncToken', encryptSecret(trimmed))
      }
      if (typeof payload.webdavUrl === 'string') {
        const rawDav = payload.webdavUrl.trim()
        const normalizedDav = normalizeSyncServerUrl(rawDav)
        if (normalizedDav || !rawDav) {
          state.cloudSync.webdavUrl = normalizedDav
          db?.setSetting('cloudSyncWebdavUrl', normalizedDav)
        } else {
          ctx.showToast('WebDAV 地址无效（公网需使用 https://）')
          return state.cloudSync
        }
      }
      if (typeof payload.webdavUsername === 'string') {
        const trimmedUser = payload.webdavUsername.trim()
        state.cloudSync.webdavUsername = trimmedUser
        db?.setSetting('cloudSyncWebdavUsername', trimmedUser)
      }
      if (typeof payload.webdavPassword === 'string') {
        state.cloudSync.webdavPassword = payload.webdavPassword
        db?.setSetting('cloudSyncWebdavPassword', encryptSecret(payload.webdavPassword))
      }
      state.cloudSync.lastError = null
      ctx.syncCloudSyncTimer()
      ctx.broadcast()
      if (ctx.isCloudSyncReady()) {
        await ctx.runCloudSyncNow(true)
      } else {
        ctx.showToast(
          state.cloudSync.enabled
            ? state.cloudSync.mode === 'webdav'
              ? '请填写完整的 WebDAV 地址、账号与应用密码'
              : '请填写完整的服务器地址与 Token'
            : '云同步已关闭'
        )
      }
      return state.cloudSync
    }
  )

  ipcMain.handle('sync:now', async (e) => {
    const isMain = isMainSender(ctx, e)
    await ctx.runCloudSyncNow(true)
    return isMain ? state.cloudSync : ctx.buildRedactedState().cloudSync
  })

  ipcMain.handle('sync:export-pairing', (e) => {
    if (!isMainSender(ctx, e)) return ''
    if (state.cloudSync.mode === 'webdav') {
      return encodeWebDavPairingCode(
        state.cloudSync.webdavUrl,
        state.cloudSync.webdavUsername,
        state.cloudSync.webdavPassword
      )
    }
    return encodeSyncPairingCode(state.cloudSync.serverUrl, state.cloudSync.token)
  })
}
