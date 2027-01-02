import React, { useEffect, useState } from 'react'
import { App as CapApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import dayjs from 'dayjs'
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Cloud,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  SunMoon,
  Tv,
  X
} from 'lucide-react'
import { parseDayBoundaryHour } from '@shared/date'
import { decodeSyncPairingCode, normalizeSyncServerUrl, type SyncPairingPayload } from '@shared/sync'
import type { AllDayReminderInterval, AnimeCollectionStatus, CloudSyncMode } from '@shared/types'
import { useBackHandler } from '../lib/backHandler'
import { MobileTimePickerButton } from './MobilePickers'
import {
  clearCustomEndpoints,
  getStoredCustomEndpoints,
  hasCustomEndpointsOverride,
  saveCustomEndpoints
} from '../lib/endpoints'
import {
  fireTestNotification,
  getPermissionHealth,
  isAndroidNative,
  openPermissionSettings,
  requestNotificationPermission,
  type PermissionHealth
} from '../lib/nativeBridge'

type SettingsSubPage = null | 'sync' | 'permissions' | 'schedule' | 'bangumi'

type Props = {
  settings: Record<string, string>
  syncing: boolean
  lastSyncAt: number | null
  lastSyncError: string | null
  themePref: 'system' | 'light' | 'dark'
  initialSubPage?: SettingsSubPage
  onConsumeInitialSubPage?: () => void
  onUpdateSetting: (key: string, value: string) => Promise<void>
  onApplyPairing: (payload: SyncPairingPayload) => Promise<void>
  onSyncNow: () => Promise<void>
  onThemeChange: (theme: 'system' | 'light' | 'dark') => void
  onToast: (msg: string) => void
}

export function SettingsTab({
  settings,
  syncing,
  lastSyncAt,
  lastSyncError,
  themePref,
  initialSubPage,
  onConsumeInitialSubPage,
  onUpdateSetting,
  onApplyPairing,
  onSyncNow,
  onThemeChange,
  onToast
}: Props) {
  const [subPage, setSubPage] = useState<SettingsSubPage>(null)
  const [licenseOpen, setLicenseOpen] = useState(false)
  useBackHandler(licenseOpen, () => setLicenseOpen(false), 80)
  useEffect(() => {
    if (initialSubPage) {
      setSubPage(initialSubPage)
      onConsumeInitialSubPage?.()
    }
  }, [initialSubPage, onConsumeInitialSubPage])
  useBackHandler(subPage !== null, () => setSubPage(null), 50)
  const [pairInput, setPairInput] = useState('')
  const [urlDraft, setUrlDraft] = useState(settings['cloudSyncUrl'] || '')
  const [tokenDraft, setTokenDraft] = useState(settings['cloudSyncToken'] || '')
  const [davUrlDraft, setDavUrlDraft] = useState(settings['cloudSyncWebdavUrl'] || '')
  const [davUserDraft, setDavUserDraft] = useState(settings['cloudSyncWebdavUsername'] || '')
  const [davPassDraft, setDavPassDraft] = useState(settings['cloudSyncWebdavPassword'] || '')
  const [bgmUser, setBgmUser] = useState(settings['bangumiUsername'] || '')
  const [bgmToken, setBgmToken] = useState(settings['bangumiToken'] || '')
  const [proxyExpanded, setProxyExpanded] = useState(false)
  const [proxyApiDraft, setProxyApiDraft] = useState(() => getStoredCustomEndpoints().bangumiApiProxyBase || '')
  const [proxyWebDraft, setProxyWebDraft] = useState(() => getStoredCustomEndpoints().bangumiWebProxyBase || '')
  const [proxyImgDraft, setProxyImgDraft] = useState(() => getStoredCustomEndpoints().bangumiImgProxyPrefix || '')
  const [proxyMapDraft, setProxyMapDraft] = useState(() => getStoredCustomEndpoints().bangumiScheduleMapUrl || '')
  const [hasProxyOverride, setHasProxyOverride] = useState(() => hasCustomEndpointsOverride())
  const [health, setHealth] = useState<PermissionHealth | null>(null)
  const externalPlayer: 'kazumi' | 'web' =
    settings['mobileExternalPlayer'] === 'web' ? 'web' : 'kazumi'

  const syncEnabled = settings['cloudSyncEnabled'] === '1'
  const syncMode: CloudSyncMode =
    settings['cloudSyncMode'] === 'server' || settings['cloudSyncMode'] === 'webdav'
      ? settings['cloudSyncMode']
      : settings['cloudSyncToken'] && !settings['cloudSyncWebdavUrl']
        ? 'server'
        : 'webdav'
  const dayBoundary = parseDayBoundaryHour(settings['dayBoundaryHour'], 4)
  const quietEnabled = settings['quietEnabled'] === '1'
  const quietStart = settings['quietStart'] || '23:30'
  const quietEnd = settings['quietEnd'] || '08:00'
  const allDayInterval = Number(settings['allDayReminderIntervalHours'] ?? 3) as AllDayReminderInterval
  const evePreview = settings['allDayEvePreviewEnabled'] !== '0'
  const syncTypes = (settings['bangumiSyncTypes'] || 'watching,wish,on_hold,completed')
    .split(',')
    .filter(Boolean) as AnimeCollectionStatus[]

  const refreshHealth = async () => {
    setHealth(await getPermissionHealth())
  }

  useEffect(() => {
    void refreshHealth()
    const onFocus = () => void refreshHealth()
    window.addEventListener('focus', onFocus)
    const listenerPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refreshHealth()
    })
    return () => {
      window.removeEventListener('focus', onFocus)
      void listenerPromise.then((h) => h.remove()).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    if (settings['cloudSyncUrl'] !== undefined) setUrlDraft(settings['cloudSyncUrl'])
    if (settings['cloudSyncToken'] !== undefined) setTokenDraft(settings['cloudSyncToken'])
    if (settings['cloudSyncWebdavUrl'] !== undefined) setDavUrlDraft(settings['cloudSyncWebdavUrl'])
    if (settings['cloudSyncWebdavUsername'] !== undefined) setDavUserDraft(settings['cloudSyncWebdavUsername'])
    if (settings['cloudSyncWebdavPassword'] !== undefined) setDavPassDraft(settings['cloudSyncWebdavPassword'])
    if (settings['bangumiUsername'] !== undefined) setBgmUser(settings['bangumiUsername'])
    if (settings['bangumiToken'] !== undefined) setBgmToken(settings['bangumiToken'])
  }, [settings])

  const handleImportPairing = async () => {
    const parsed = decodeSyncPairingCode(pairInput)
    if (!parsed) {
      onToast('配对码无效')
      return
    }
    const targetUrl = parsed.mode === 'webdav' ? parsed.webdavUrl : parsed.serverUrl
    if (
      isAndroidNative() &&
      /^http:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::|\/|$)/i.test(targetUrl) &&
      !/^http:\/\/127\.0\.0\.1(?::|\/|$)/i.test(targetUrl)
    ) {
      onToast('安卓端不支持局域网 IP 明文 HTTP，请改用 HTTPS 或 .local')
      return
    }
    if (parsed.mode === 'webdav') {
      setDavUrlDraft(parsed.webdavUrl)
      setDavUserDraft(parsed.webdavUsername)
      setDavPassDraft(parsed.webdavPassword)
    } else {
      setUrlDraft(parsed.serverUrl)
      setTokenDraft(parsed.token)
    }
    setPairInput('')
    await onApplyPairing(parsed)
  }

  const toggleSyncType = async (type: AnimeCollectionStatus) => {
    const next = syncTypes.includes(type)
      ? syncTypes.filter((t) => t !== type)
      : [...syncTypes, type]
    if (next.length === 0) return
    await onUpdateSetting('bangumiSyncTypes', next.join(','))
  }

  const syncSummary = lastSyncError
    ? { text: '同步异常', color: 'var(--urgent)' }
    : syncEnabled
      ? lastSyncAt
        ? { text: `已同步 ${dayjs(lastSyncAt).format('HH:mm')}`, color: 'var(--ok)' }
        : { text: '已启用', color: 'var(--anime)' }
      : { text: '未启用', color: 'var(--text-muted)' }

  const needsExactAlarmCheck = !health || health.sdkInt === 0 || health.sdkInt >= 31
  const missingPermCount = health
    ? [
        !health.notificationsGranted,
        needsExactAlarmCheck && !health.exactAlarmGranted,
        !health.batteryOptimizationIgnored
      ].filter(Boolean).length
    : 0

  const permSummary = !health
    ? { text: '检测中', color: 'var(--text-muted)' }
    : missingPermCount === 0
      ? { text: '正常', color: 'var(--ok)' }
      : { text: `待开启 ${missingPermCount} 项`, color: 'var(--urgent)' }

  const scheduleSummary = `${String(dayBoundary).padStart(2, '0')}:00 · ${allDayInterval > 0 ? `${allDayInterval}h` : '关'}`
  const bgmSummary = (settings['bangumiUsername'] || '').trim() ? '已绑定' : '未配置'

  if (subPage !== null) {
    const titleMap: Record<Exclude<SettingsSubPage, null>, string> = {
      sync: '云同步',
      permissions: '提醒权限',
      schedule: '日程与提醒',
      bangumi: 'Bangumi'
    }

    return (
      <div className="px-4 pt-3 pb-24 space-y-3.5 max-w-lg mx-auto">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSubPage(null)}
            className="flex items-center gap-1 -ml-1.5 px-1.5 py-1 rounded-xl btn-press"
            style={{ color: 'var(--text)' }}
          >
            <ChevronLeft size={20} style={{ color: 'var(--text-sub)' }} />
            <h1 className="text-[19px] font-bold tracking-tight">{titleMap[subPage]}</h1>
          </button>

          {subPage === 'sync' && (
            <button
              type="button"
              onClick={() => void onUpdateSetting('cloudSyncEnabled', syncEnabled ? '0' : '1')}
              className="min-h-[36px] px-3 rounded-full text-xs font-semibold"
              style={{
                background: syncEnabled ? 'var(--anime)' : 'var(--surface-subtle)',
                color: syncEnabled ? 'var(--on-anime)' : 'var(--text-sub)'
              }}
            >
              {syncEnabled ? '已启用' : '已关闭'}
            </button>
          )}

          {subPage === 'permissions' && (
            <button
              type="button"
              onClick={() => void refreshHealth()}
              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold"
              style={{ background: 'var(--surface-subtle)', color: 'var(--anime)' }}
            >
              刷新
            </button>
          )}
        </div>

        {subPage === 'sync' && (
          <div className="card p-4 space-y-3">
            <div className="flex gap-1.5 text-xs">
              {([
                ['webdav', 'WebDAV'],
                ['server', '自建服务器']
              ] as [CloudSyncMode, string][]).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => void onUpdateSetting('cloudSyncMode', m)}
                  className="flex-1 min-h-[36px] rounded-xl font-semibold"
                  style={{
                    background: syncMode === m ? 'var(--anime-soft)' : 'var(--surface-subtle)',
                    color: syncMode === m ? 'var(--anime)' : 'var(--text-sub)'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={pairInput}
                onChange={(e) => setPairInput(e.target.value)}
                placeholder="RNPAIR: 配对码"
                className="flex-1 h-9 px-3 rounded-xl text-xs"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
              />
              <button
                type="button"
                onClick={() => void handleImportPairing()}
                className="h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0"
                style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
              >
                <ClipboardPaste size={13} />
                导入
              </button>
            </div>

            {syncMode === 'webdav' ? (
              <div className="space-y-2 text-xs">
                <input
                  type="text"
                  value={davUrlDraft}
                  onChange={(e) => setDavUrlDraft(e.target.value)}
                  placeholder="https://dav.jianguoyun.com/dav/ReminNote"
                  className="w-full h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <input
                  type="text"
                  value={davUserDraft}
                  onChange={(e) => setDavUserDraft(e.target.value)}
                  placeholder="账号"
                  className="w-full h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <input
                  type="password"
                  value={davPassDraft}
                  onChange={(e) => setDavPassDraft(e.target.value)}
                  placeholder="应用密码"
                  className="w-full h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <input
                  type="text"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="服务器地址"
                  className="w-full h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <input
                  type="password"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  placeholder="Bearer Token"
                  className="w-full h-9 px-3 rounded-xl tabular"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
              <span
                className="truncate"
                style={{ color: lastSyncError ? 'var(--urgent)' : 'var(--text-sub)' }}
              >
                {lastSyncError
                  ? lastSyncError
                  : lastSyncAt
                    ? dayjs(lastSyncAt).format('MM-DD HH:mm:ss')
                    : '未同步'}
              </span>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const checkAndroidPlainIp = (u: string): boolean =>
                      isAndroidNative() &&
                      /^http:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::|\/|$)/i.test(u) &&
                      !/^http:\/\/127\.0\.0\.1(?::|\/|$)/i.test(u)
                    if (syncMode === 'webdav') {
                      const cleanUrl = normalizeSyncServerUrl(davUrlDraft)
                      if (!cleanUrl || !davUserDraft.trim() || !davPassDraft) {
                        onToast('请填写有效 HTTPS 或 .local 地址及账号密码')
                        return
                      }
                      if (checkAndroidPlainIp(cleanUrl)) {
                        onToast('安卓端不支持局域网 IP 明文 HTTP，请改用 HTTPS 或 .local')
                        return
                      }
                      void onApplyPairing({
                        v: 2,
                        mode: 'webdav',
                        webdavUrl: cleanUrl,
                        webdavUsername: davUserDraft.trim(),
                        webdavPassword: davPassDraft
                      })
                    } else {
                      const cleanUrl = normalizeSyncServerUrl(urlDraft)
                      if (!cleanUrl || tokenDraft.trim().length < 16) {
                        onToast('请填写有效 HTTPS 或 .local 地址及 16 位以上 Token')
                        return
                      }
                      if (checkAndroidPlainIp(cleanUrl)) {
                        onToast('安卓端不支持局域网 IP 明文 HTTP，请改用 HTTPS 或 .local')
                        return
                      }
                      void onApplyPairing({
                        v: 2,
                        mode: 'server',
                        serverUrl: cleanUrl,
                        token: tokenDraft.trim()
                      })
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-lg font-semibold"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  保存
                </button>
                <button
                  type="button"
                  disabled={syncing || !syncEnabled}
                  onClick={() => void onSyncNow()}
                  className="min-h-[36px] px-3 rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50"
                  style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
                >
                  <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
                  同步
                </button>
              </div>
            </div>
          </div>
        )}

        {subPage === 'permissions' && (
          <div className="card p-4 space-y-2.5">
            {health && (
              <div className="space-y-2 text-xs">
                <HealthRow
                  ok={health.notificationsGranted}
                  label="通知权限"
                  actionLabel={health.notificationsGranted ? '已开启' : '去授权'}
                  onAction={async () => {
                    const granted = await requestNotificationPermission()
                    if (!granted) await openPermissionSettings('notifications')
                    await refreshHealth()
                  }}
                />
                {/xiaomi|redmi|poco/i.test(health.manufacturer || '') && (
                  <button
                    type="button"
                    onClick={() => void openPermissionSettings('notifications')}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center justify-between gap-1"
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <span>小米 / HyperOS 需另开「悬浮通知」· 点此去开启</span>
                    <ChevronRight size={13} className="shrink-0" />
                  </button>
                )}
                {needsExactAlarmCheck && (
                  <HealthRow
                    ok={health.exactAlarmGranted}
                    label="精确提醒"
                    actionLabel={health.exactAlarmGranted ? '已开启' : '去开启'}
                    onAction={async () => {
                      await openPermissionSettings('exact_alarm')
                    }}
                  />
                )}
                <HealthRow
                  ok={health.batteryOptimizationIgnored}
                  label="电池无限制"
                  actionLabel={health.batteryOptimizationIgnored ? '已放行' : '去设置'}
                  onAction={async () => {
                    await openPermissionSettings('battery')
                  }}
                />
                <HealthRow
                  ok={true}
                  label="自启动管理"
                  actionLabel="去设置"
                  onAction={async () => {
                    await openPermissionSettings('autostart')
                  }}
                  neutral
                />
                {health.sdkInt > 0 && (
                  <div className="pt-1 text-center text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                    {health.manufacturer} · Android {health.androidRelease || '?'} (API {health.sdkInt})
                  </div>
                )}
              </div>
            )}

            {isAndroidNative() && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await fireTestNotification()
                  onToast(ok ? '已发送测试通知' : '请先开启通知权限')
                }}
                className="w-full h-9 rounded-xl text-xs font-semibold"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                发送测试通知
              </button>
            )}
          </div>
        )}

        {subPage === 'schedule' && (
          <div className="card p-4 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                换日时间
              </span>
              <div className="flex gap-1.5">
                {[0, 3, 4, 5].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => void onUpdateSetting('dayBoundaryHour', String(h))}
                    className="min-h-[36px] px-2.5 rounded-lg font-semibold tabular"
                    style={{
                      background: dayBoundary === h ? 'var(--accent)' : 'var(--surface-subtle)',
                      color: dayBoundary === h ? 'var(--on-accent)' : 'var(--text-sub)'
                    }}
                  >
                    {String(h).padStart(2, '0')}:00
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                全天复提醒
              </span>
              <div className="flex gap-1.5">
                {([
                  [0, '关闭'],
                  [2, '2h'],
                  [3, '3h'],
                  [4, '4h']
                ] as [AllDayReminderInterval, string][]).map(([h, label]) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => void onUpdateSetting('allDayReminderIntervalHours', String(h))}
                    className="min-h-[36px] px-2.5 rounded-lg font-semibold tabular"
                    style={{
                      background: allDayInterval === h ? 'var(--accent)' : 'var(--surface-subtle)',
                      color: allDayInterval === h ? 'var(--on-accent)' : 'var(--text-sub)'
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                提前 1 天预告
              </span>
              <button
                type="button"
                onClick={() => void onUpdateSetting('allDayEvePreviewEnabled', evePreview ? '0' : '1')}
                className="min-h-[36px] px-3 rounded-lg font-semibold"
                style={{
                  background: evePreview ? 'var(--spark-soft)' : 'var(--surface-subtle)',
                  color: evePreview ? 'var(--spark)' : 'var(--text-muted)'
                }}
              >
                {evePreview ? '开' : '关'}
              </button>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={() => void onUpdateSetting('quietEnabled', quietEnabled ? '0' : '1')}
                className="min-h-[36px] px-3 rounded-lg font-semibold"
                style={{
                  background: quietEnabled ? 'var(--spark)' : 'var(--surface-subtle)',
                  color: quietEnabled ? 'var(--on-spark)' : 'var(--text-sub)'
                }}
              >
                免打扰：{quietEnabled ? '开' : '关'}
              </button>
              <div className="flex items-center gap-1.5">
                <MobileTimePickerButton
                  value={quietStart}
                  onChange={(v) => void onUpdateSetting('quietStart', v)}
                  title="免打扰开始"
                  className="min-h-[36px] px-2.5 rounded-lg text-xs"
                />
                <span>—</span>
                <MobileTimePickerButton
                  value={quietEnd}
                  onChange={(v) => void onUpdateSetting('quietEnd', v)}
                  title="免打扰结束"
                  className="min-h-[36px] px-2.5 rounded-lg text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {subPage === 'bangumi' && (
          <div className="space-y-3 text-xs">
            <div className="card p-4 space-y-3">
              <div className="grid gap-2">
                <input
                  type="text"
                  value={bgmUser}
                  onChange={(e) => setBgmUser(e.target.value)}
                  placeholder="用户名 / UID"
                  className="h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <input
                  type="password"
                  value={bgmToken}
                  onChange={(e) => setBgmToken(e.target.value)}
                  placeholder="Access Token（可选）"
                  className="h-9 px-3 rounded-xl"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const url = 'https://next.bgm.tv/demo/access-token'
                    try {
                      await Browser.open({ url })
                    } catch {
                      window.open(url, '_blank', 'noopener,noreferrer')
                    }
                  }}
                  className="self-start text-[11px] font-semibold inline-flex items-center gap-1"
                  style={{ color: 'var(--anime)' }}
                >
                  获取 Access Token
                  <ExternalLink size={11} />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {([
                    ['watching', '在看'],
                    ['wish', '想看'],
                    ['on_hold', '搁置'],
                    ['completed', '看过']
                  ] as [AnimeCollectionStatus, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => void toggleSyncType(id)}
                      className="min-h-[36px] px-2.5 rounded-lg font-semibold"
                      style={{
                        background: syncTypes.includes(id) ? 'var(--anime-soft)' : 'var(--surface-subtle)',
                        color: syncTypes.includes(id) ? 'var(--anime)' : 'var(--text-muted)'
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateSetting('bangumiUsername', bgmUser.trim())
                    await onUpdateSetting('bangumiToken', bgmToken.trim())
                    onToast('已保存')
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg font-semibold"
                  style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
                >
                  保存
                </button>
              </div>
            </div>

            <div className="card p-4 flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                外部播放器
              </span>
              <div className="flex gap-1.5">
                {([
                  ['kazumi', 'Kazumi'],
                  ['web', '仅网页']
                ] as ['kazumi' | 'web', string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void onUpdateSetting('mobileExternalPlayer', id)}
                    className="min-h-[36px] px-2.5 rounded-lg font-semibold"
                    style={{
                      background: externalPlayer === id ? 'var(--anime-soft)' : 'var(--surface-subtle)',
                      color: externalPlayer === id ? 'var(--anime)' : 'var(--text-sub)'
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="card p-4 space-y-2.5">
              <button
                type="button"
                onClick={() => setProxyExpanded((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                  自定义反代
                </span>
                <span className="flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  <span style={{ color: hasProxyOverride ? 'var(--anime)' : 'var(--text-muted)' }}>
                    {hasProxyOverride ? '已配置' : '默认'}
                  </span>
                  {proxyExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
              </button>

              {proxyExpanded && (
                <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                  <input
                    type="url"
                    value={proxyApiDraft}
                    onChange={(e) => setProxyApiDraft(e.target.value)}
                    placeholder="API 反代 https://.../bgm-api"
                    className="w-full h-9 px-3 rounded-xl"
                    style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                  <input
                    type="url"
                    value={proxyWebDraft}
                    onChange={(e) => setProxyWebDraft(e.target.value)}
                    placeholder="网页反代 https://.../bgm"
                    className="w-full h-9 px-3 rounded-xl"
                    style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                  <input
                    type="url"
                    value={proxyImgDraft}
                    onChange={(e) => setProxyImgDraft(e.target.value)}
                    placeholder="封面反代 https://.../bgm-img"
                    className="w-full h-9 px-3 rounded-xl"
                    style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                  <input
                    type="url"
                    value={proxyMapDraft}
                    onChange={(e) => setProxyMapDraft(e.target.value)}
                    placeholder="放送表反代 https://.../schedule-map"
                    className="w-full h-9 px-3 rounded-xl"
                    style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                  <div className="flex justify-end gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        clearCustomEndpoints()
                        setProxyApiDraft('')
                        setProxyWebDraft('')
                        setProxyImgDraft('')
                        setProxyMapDraft('')
                        setHasProxyOverride(false)
                        onToast('已恢复默认')
                      }}
                      className="min-h-[36px] px-3 rounded-lg font-semibold"
                      style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                    >
                      恢复默认
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        saveCustomEndpoints({
                          bangumiApiProxyBase: proxyApiDraft,
                          bangumiWebProxyBase: proxyWebDraft,
                          bangumiImgProxyPrefix: proxyImgDraft,
                          bangumiScheduleMapUrl: proxyMapDraft
                        })
                        setHasProxyOverride(hasCustomEndpointsOverride())
                        onToast('已保存')
                      }}
                      className="min-h-[36px] px-3.5 rounded-lg font-semibold"
                      style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
                    >
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="px-4 pt-3 pb-24 space-y-3.5 max-w-lg mx-auto">
      <h1 className="text-[22px] font-bold tracking-tight">设置</h1>

      {/* 分组导航列表 */}
      <div className="card divide-y" style={{ borderColor: 'var(--border)' }}>
        <NavRow
          icon={<Cloud size={17} style={{ color: 'var(--anime)' }} />}
          label="云同步"
          value={syncSummary.text}
          valueColor={syncSummary.color}
          onClick={() => setSubPage('sync')}
        />
        <NavRow
          icon={<Bell size={17} style={{ color: 'var(--accent)' }} />}
          label="提醒权限"
          value={permSummary.text}
          valueColor={permSummary.color}
          onClick={() => setSubPage('permissions')}
        />
        <NavRow
          icon={<Clock size={17} style={{ color: 'var(--spark)' }} />}
          label="日程与提醒"
          value={scheduleSummary}
          onClick={() => setSubPage('schedule')}
        />
        <NavRow
          icon={<Tv size={17} style={{ color: 'var(--anime)' }} />}
          label="Bangumi"
          value={bgmSummary}
          onClick={() => setSubPage('bangumi')}
        />
      </div>

      {/* 外观 */}
      <div className="card p-3.5 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2.5 font-semibold text-[14px]">
          <SunMoon size={17} style={{ color: 'var(--spark)' }} />
          <span>外观</span>
        </div>
        <div className="flex p-1 rounded-xl gap-0.5" style={{ background: 'var(--surface-subtle)' }}>
          {([
            ['system', '自动'],
            ['light', '浅色'],
            ['dark', '深色']
          ] as ['system' | 'light' | 'dark', string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onThemeChange(id)}
              className="min-h-[36px] px-2.5 rounded-lg font-semibold"
              style={{
                background: themePref === id ? 'var(--surface)' : 'transparent',
                color: themePref === id ? 'var(--text)' : 'var(--text-sub)'
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setLicenseOpen(true)}
        className="w-full text-center text-[11px] tabular pt-1 space-y-0.5 rounded-xl py-2"
        style={{ color: 'var(--text-muted)' }}
      >
        <div>ReminNote v2.5.0</div>
        <div className="underline underline-offset-2">
          代码 GPL-3.0-or-later · 内置立绘 CC BY-NC-SA 4.0
        </div>
      </button>

      {licenseOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setLicenseOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="开源许可与署名"
            className="w-full max-w-lg rounded-t-[24px] p-4 space-y-3 safe-bottom text-xs max-h-[75vh] overflow-y-auto"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">开源许可与署名</h3>
              <button
                type="button"
                onClick={() => setLicenseOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2 leading-relaxed" style={{ color: 'var(--text-sub)' }}>
              <div>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>源代码许可：</span>
                GPL-3.0-or-later（GNU General Public License v3.0 or later）
              </div>
              <div>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>内置立绘：</span>
                CC BY-NC-SA 4.0（独立于源代码许可）
              </div>
              <div>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>主要依赖：</span>
                React、Capacitor、Tailwind CSS、OkHttp、AndroidX WorkManager、Lucide、Day.js、idb
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                完整 LICENSE、NOTICE.md、ASSETS-LICENSE.md 已随安装包附带于 assets/licenses/。
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function NavRow({
  icon,
  label,
  value,
  valueColor,
  onClick
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueColor?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left btn-press"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {icon}
        <span className="text-[14px] font-semibold truncate">{label}</span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span
          className="text-xs font-medium tabular"
          style={{ color: valueColor || 'var(--text-sub)' }}
        >
          {value}
        </span>
        <ChevronRight size={15} style={{ color: 'var(--text-muted)' }} />
      </div>
    </button>
  )
}

function HealthRow({
  ok,
  label,
  actionLabel,
  onAction,
  neutral = false
}: {
  ok: boolean
  label: string
  actionLabel: string
  onAction: () => void | Promise<void>
  neutral?: boolean
}) {
  return (
    <div
      className="flex items-center justify-between gap-2 p-2.5 rounded-xl"
      style={{ background: 'var(--surface-subtle)' }}
    >
      <div className="flex items-center gap-2 min-w-0">
        {neutral ? (
          <ShieldAlert size={15} style={{ color: 'var(--anime)' }} className="shrink-0" />
        ) : ok ? (
          <CheckCircle2 size={15} style={{ color: 'var(--ok)' }} className="shrink-0" />
        ) : (
          <ShieldAlert size={15} style={{ color: 'var(--urgent)' }} className="shrink-0" />
        )}
        <span className="truncate font-medium">{label}</span>
      </div>
      <button
        type="button"
        onClick={() => void onAction()}
        className="min-h-[36px] px-3 rounded-lg font-semibold shrink-0"
        style={{
          background: neutral ? 'var(--surface)' : ok ? 'var(--ok-soft)' : 'var(--urgent)',
          color: neutral ? 'var(--anime)' : ok ? 'var(--ok)' : 'var(--on-urgent)'
        }}
      >
        {actionLabel}
      </button>
    </div>
  )
}
