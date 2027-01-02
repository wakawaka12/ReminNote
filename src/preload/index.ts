import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppState,
  GlassMaterial,
  PetScale,
  ReminNoteApi,
  SkinId,
  WidgetMode
} from '../shared/types'

const api: ReminNoteApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  onStateChange: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, next: AppState): void => cb(next)
    ipcRenderer.on('state:update', listener)
    return () => ipcRenderer.removeListener('state:update', listener)
  },
  setSkin: (skin: SkinId) => ipcRenderer.invoke('skin:set', skin),
  setMaterial: (material: GlassMaterial) => ipcRenderer.invoke('material:set', material),
  setOpacity: (opacity: number) => ipcRenderer.invoke('opacity:set', opacity),
  setDayBoundaryHour: (hour: number) => ipcRenderer.invoke('boundary:set', hour),
  setQuietHours: (payload) => ipcRenderer.invoke('quiet:set', payload),
  setAllDayReminderConfig: (payload) => ipcRenderer.invoke('allday:set-config', payload),
  toggleMute: () => ipcRenderer.invoke('mute:toggle'),
  setSideOpen: (open: boolean) => ipcRenderer.invoke('side:set', open),
  openMainWindow: (page?: string) => ipcRenderer.invoke('main:open', page),
  minimizeMainWindow: () => ipcRenderer.invoke('main:minimize'),
  toggleMaximizeMainWindow: () => ipcRenderer.invoke('main:toggle-maximize'),
  hideMainWindow: () => ipcRenderer.invoke('main:hide'),
  hideCapture: (draft?: string) => ipcRenderer.invoke('capture:hide', draft),
  toggleCapture: () => ipcRenderer.invoke('capture:toggle'),
  setCaptureDraft: (draft: string) => ipcRenderer.invoke('capture:draft', draft),
  pasteCaptureImage: () => ipcRenderer.invoke('capture:paste-image'),
  clearCaptureImage: () => ipcRenderer.invoke('capture:clear-image'),
  submitCapture: (payload) => ipcRenderer.invoke('capture:submit', payload),
  setBubbleIgnoreMouse: (ignore: boolean) => ipcRenderer.send('bubble:ignore-mouse', ignore),
  setBubbleHover: (source, hovered) => ipcRenderer.send('bubble:hover-change', source, hovered),
  bubbleDragStart: () => ipcRenderer.send('bubble:drag-start'),
  bubbleDragMove: () => ipcRenderer.send('bubble:drag-move'),
  bubbleDragEnd: () => ipcRenderer.send('bubble:drag-end'),
  triggerAlert: (kind, delaySec) => ipcRenderer.invoke('alert:trigger', kind, delaySec),
  resolveAlert: (id, action, snoozeMin) => ipcRenderer.invoke('alert:resolve', id, action, snoozeMin),
  clearAlerts: () => ipcRenderer.invoke('alert:clear'),
  createTaskFromText: (
    text: string,
    defaultWorkDate?: string,
    urgent?: boolean,
    imagePath?: string | null
  ) => ipcRenderer.invoke('task:create-text', text, defaultWorkDate, urgent, imagePath),
  updateTask: (input) => ipcRenderer.invoke('task:update', input),
  pasteAttachmentImage: () => ipcRenderer.invoke('attachment:paste-clipboard'),
  pickAttachmentImage: () => ipcRenderer.invoke('attachment:pick-image'),
  listTasksByDate: (workDate: string) => ipcRenderer.invoke('task:list-by-date', workDate),
  toggleTask: (id: string) => ipcRenderer.invoke('task:toggle', id),
  toggleTaskUrgent: (id: string) => ipcRenderer.invoke('task:toggle-urgent', id),
  deleteTask: (id: string) => ipcRenderer.invoke('task:delete', id),
  deferTaskToToday: (id: string) => ipcRenderer.invoke('task:defer', id),
  deferAllOverdueToToday: () => ipcRenderer.invoke('task:defer-overdue'),
  promoteNoteToTask: (id: string) => ipcRenderer.invoke('note:promote', id),
  archiveNoteToMarkdown: (id: string) => ipcRenderer.invoke('note:archive', id),
  dismissNote: (id: string) => ipcRenderer.invoke('note:dismiss', id),
  undoToast: () => ipcRenderer.invoke('toast:undo'),
  watchAnimeEp: (id: string) => ipcRenderer.invoke('anime:watch', id),
  searchBangumi: (keyword: string) => ipcRenderer.invoke('bangumi:search', keyword),
  fetchBangumiCalendar: () => ipcRenderer.invoke('bangumi:calendar'),
  subscribeAnime: (candidate) => ipcRenderer.invoke('anime:subscribe', candidate),
  updateAnimeSchedule: (payload) => ipcRenderer.invoke('anime:update-schedule', payload),
  setAnimeCollectionStatus: (id, status) => ipcRenderer.invoke('anime:set-status', id, status),
  removeAnime: (id: string) => ipcRenderer.invoke('anime:remove', id),
  saveBangumiConfig: (payload) => ipcRenderer.invoke('bangumi:config', payload),
  syncBangumiWatching: () => ipcRenderer.invoke('bangumi:sync'),
  pickKazumiPath: () => ipcRenderer.invoke('kazumi:pick'),
  detectKazumiPath: () => ipcRenderer.invoke('kazumi:detect'),
  clearKazumiPath: () => ipcRenderer.invoke('kazumi:clear'),
  getEndpointsConfig: () => ipcRenderer.invoke('endpoints:get'),
  saveEndpointsConfig: (payload) => ipcRenderer.invoke('endpoints:save', payload),
  runBackupNow: () => ipcRenderer.invoke('backup:run'),
  openKazumi: (title?: string, bgmSubjectId?: number | null) =>
    ipcRenderer.invoke('kazumi:open', title, bgmSubjectId),
  openFolder: (kind) => ipcRenderer.invoke('folder:open', kind),
  openExternalUrl: (url: string) => ipcRenderer.invoke('url:open', url),
  openBangumiWeb: (path?: string) => ipcRenderer.invoke('bangumi:open-web', path),
  openTransparencySettings: () => ipcRenderer.invoke('system:open-transparency-settings'),
  setAutoLaunch: (enabled: boolean) => ipcRenderer.invoke('system:set-auto-launch', enabled),
  checkFullscreenNow: () => ipcRenderer.invoke('fullscreen:check'),
  setWidgetMode: (mode: WidgetMode) => ipcRenderer.invoke('pet:set-widget-mode', mode),
  setPetScale: (scale: PetScale) => ipcRenderer.invoke('pet:set-scale', scale),
  setPetSkin: (skinId: string) => ipcRenderer.invoke('pet:set-skin', skinId),
  setPetPrefs: (payload) => ipcRenderer.invoke('pet:set-prefs', payload),
  reloadPetSkins: () => ipcRenderer.invoke('pet:reload-skins'),
  petIgnoreMouse: (ignore: boolean) => ipcRenderer.send('pet:ignore-mouse', ignore),
  petHoverChange: (hovered: boolean) => ipcRenderer.send('pet:hover-change', hovered),
  petDragStart: () => ipcRenderer.send('pet:drag-start'),
  petDragMove: () => ipcRenderer.send('pet:drag-move'),
  petDragEnd: () => ipcRenderer.send('pet:drag-end'),
  petInteract: (zone) => ipcRenderer.invoke('pet:interact', zone),
  petFeed: () => ipcRenderer.invoke('pet:feed'),
  petOpenMenu: () => ipcRenderer.send('pet:open-menu'),
  petCloseMenu: () => ipcRenderer.send('pet:close-menu'),
  petDismissSpeech: (muteToday?: boolean, keepAlert?: boolean) =>
    ipcRenderer.invoke('pet:dismiss-speech', muteToday, keepAlert),
  petSpeechAction: () => ipcRenderer.invoke('pet:speech-action'),
  petSnapToTaskbar: () => ipcRenderer.invoke('pet:snap-taskbar'),
  petToggleDock: () => ipcRenderer.invoke('pet:toggle-dock'),
  refreshAgyQuota: () => ipcRenderer.invoke('agy:refresh'),
  setAgyQuotaPrefs: (payload) => ipcRenderer.invoke('agy:set-prefs', payload),
  pickAgyCliPath: () => ipcRenderer.invoke('agy:pick-cli'),
  detectAgyCliPath: () => ipcRenderer.invoke('agy:detect-cli'),
  setLocalBridgeConfig: (payload) => ipcRenderer.invoke('bridge:set-config', payload),
  regenerateLocalBridgeToken: () => ipcRenderer.invoke('bridge:regenerate-token'),
  setCloudSyncConfig: (payload) => ipcRenderer.invoke('sync:set-config', payload),
  runCloudSyncNow: () => ipcRenderer.invoke('sync:now'),
  getCloudSyncPairingCode: () => ipcRenderer.invoke('sync:export-pairing'),
  onChime: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, urgent?: boolean): void => cb(urgent)
    ipcRenderer.on('alert:chime', listener)
    return () => ipcRenderer.removeListener('alert:chime', listener)
  },
  onMainPage: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, page: string): void => cb(page)
    ipcRenderer.on('main:page', listener)
    return () => ipcRenderer.removeListener('main:page', listener)
  },
  onCaptureFocus: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('capture:focus', listener)
    return () => ipcRenderer.removeListener('capture:focus', listener)
  }
}

contextBridge.exposeInMainWorld('reminnote', api)
