import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  RefreshCw
} from 'lucide-react'
import { formatQuotaCountdown, formatQuotaResetLocal } from '@shared/agyQuota'
import type { GlassMaterial, SkinId } from '@shared/types'
import { SYNC_TYPE_OPTIONS } from './constants'
import type { SettingsSubPanelsProps } from './tabProps'

export function SettingsSubPanels(props: SettingsSubPanelsProps): React.JSX.Element {
  const {
    state, settingsSection, bgmUserInput, setBgmUserInput, bgmTokenInput, setBgmTokenInput,
    bgmSyncing, bgmConfigHint, setBgmConfigHint, desktopProxyExpanded, setDesktopProxyExpanded,
    proxyApiDraft, setProxyApiDraft, proxyWebDraft, setProxyWebDraft, proxyImgDraft,
    setProxyImgDraft, proxyMapDraft, setProxyMapDraft, hasDesktopProxy, setHasDesktopProxy,
    showBridgeToken, setShowBridgeToken, bridgePortDraft, setBridgePortDraft,
    bridgeCopied, setBridgeCopied, bridgeExpanded, setBridgeExpanded,
    toggleSyncType, handleSyncWatching
  } = props

  return (
    <>
                {/* 反重力额度 */}
                {settingsSection === 'quota' && (
                  <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold flex items-center gap-1.5"
                        style={{
                          background: state.agyQuota.antigravityRunning
                            ? 'var(--accent-spark-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.antigravityRunning
                            ? 'var(--accent-spark-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{
                            background: state.agyQuota.antigravityRunning
                              ? 'var(--status-success)'
                              : 'var(--text-muted)'
                          }}
                        />
                        {state.agyQuota.antigravityRunning ? '运行中' : '待机'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setAgyQuotaPrefs({
                              enabled: !state.agyQuota.enabled
                            })
                          }
                          className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.agyQuota.enabled ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                            color: state.agyQuota.enabled ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.agyQuota.enabled ? '已启用' : '已关闭'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.refreshAgyQuota()}
                          disabled={state.agyQuota.loading}
                          className="ctrl-btn px-2.5 py-1 font-semibold flex items-center gap-1 disabled:opacity-60"
                        >
                          <RefreshCw
                            size={12}
                            strokeWidth={2}
                            className={state.agyQuota.loading ? 'animate-spin' : ''}
                          />
                          {state.agyQuota.loading ? '查询中' : '刷新'}
                        </button>
                      </div>
                    </div>

                    {state.agyQuota.lastError && (
                      <div
                        className="px-3 py-2 rounded-[8px] text-xs"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        {state.agyQuota.lastError}
                      </div>
                    )}

                    {state.agyQuota.buckets.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {state.agyQuota.buckets.map((b) => {
                          const pctColor =
                            b.remainingPct <= state.agyQuota.lowThresholdPct
                              ? 'var(--accent-urgent)'
                              : b.remainingPct <= 40
                                ? '#F59E0B'
                                : 'var(--status-success)'
                          const localReset = formatQuotaResetLocal(b.resetTime)
                          return (
                            <div
                              key={b.id}
                              className="p-2.5 rounded-[10px] space-y-1.5"
                              style={{
                                background: 'var(--ctrl-bg)',
                                border: '1px solid var(--card-border)'
                              }}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold truncate">
                                  {b.groupShort} · {b.windowLabel}
                                </span>
                                <span className="font-semibold tabular" style={{ color: pctColor }}>
                                  {b.remainingPct}%
                                </span>
                              </div>
                              <div
                                className="h-2 rounded-full overflow-hidden"
                                style={{ background: 'rgba(128,128,128,0.18)' }}
                              >
                                <div
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{
                                    width: `${Math.max(2, Math.min(100, b.remainingPct))}%`,
                                    background: pctColor
                                  }}
                                />
                              </div>
                              <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                                {b.resetTime
                                  ? `${formatQuotaCountdown(b.resetTime)}${localReset ? ` · ${localReset}` : ''}`
                                  : '已满额'}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div
                        className="px-3 py-2.5 rounded-[8px] text-xs"
                        style={{ background: 'var(--ctrl-bg)', color: 'var(--text-muted)' }}
                      >
                        暂无数据
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="flex items-center gap-1">
                        <span style={{ color: 'var(--text-sub)' }}>低阈值</span>
                        {[10, 20, 30].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() =>
                              void window.reminnote.setAgyQuotaPrefs({ lowThresholdPct: pct })
                            }
                            className="px-2 py-1 rounded-[7px] font-semibold tabular cursor-pointer"
                            style={{
                              background:
                                state.agyQuota.lowThresholdPct === pct
                                  ? 'var(--accent-task)'
                                  : 'var(--ctrl-bg)',
                              color:
                                state.agyQuota.lowThresholdPct === pct ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyLow: !state.agyQuota.notifyLow
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyLow
                            ? 'var(--accent-task-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyLow
                            ? 'var(--accent-task-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        低额：{state.agyQuota.notifyLow ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyReset: !state.agyQuota.notifyReset
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyReset
                            ? 'var(--accent-spark-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyReset
                            ? 'var(--accent-spark-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        重置：{state.agyQuota.notifyReset ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setAgyQuotaPrefs({
                            notifyUrgent: !state.agyQuota.notifyUrgent
                          })
                        }
                        className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                        style={{
                          background: state.agyQuota.notifyUrgent
                            ? 'var(--accent-urgent-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.agyQuota.notifyUrgent
                            ? 'var(--accent-urgent-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        紧急：{state.agyQuota.notifyUrgent ? '开' : '关'}
                      </button>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div style={{ color: 'var(--text-sub)' }}>agy CLI</div>
                      <div className="flex items-center gap-2">
                        <code
                          className="flex-1 px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {state.agyQuota.cliPath || '未检测到 agy.exe'}
                        </code>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.detectAgyCliPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          识别
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.pickAgyCliPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          选择
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 外观 */}
                {settingsSection === 'appearance' && (
                  <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>材质</span>
                      <div className="flex items-center gap-1.5">
                        {([
                          ['acrylic', 'Acrylic'],
                          ['mica', 'Mica'],
                          ['none', '不透明']
                        ] as [GlassMaterial, string][]).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void window.reminnote.setMaterial(m)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.material === m ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                              color: state.material === m ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>配色</span>
                      <div className="flex items-center gap-1.5">
                        {([
                          ['mica', '晨光浅色'],
                          ['acrylic', '深夜暗色'],
                          ['dusk', '暖暮夜']
                        ] as [SkinId, string][]).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => void window.reminnote.setSkin(id)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.skin === id ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                              color: state.skin === id ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-sub)' }}>通透度</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={30}
                          max={75}
                          value={state.opacity}
                          onChange={(e) => void window.reminnote.setOpacity(Number(e.target.value))}
                          className="w-40 cursor-pointer"
                          style={{ accentColor: 'var(--accent-task)' }}
                        />
                        <span className="tabular font-semibold w-9 text-right">{state.opacity}%</span>
                      </div>
                    </div>

                    {!state.windowsTransparencyEnabled && state.material !== 'none' && (
                      <div
                        className="p-2.5 rounded-[8px] flex flex-wrap items-center justify-between gap-2"
                        style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                      >
                        <span>系统透明效果已关闭</span>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openTransparencySettings()}
                          className="px-2.5 py-1 rounded-[6px] font-semibold text-white cursor-pointer shrink-0"
                          style={{ background: 'var(--accent-anime)' }}
                        >
                          去开启
                        </button>
                      </div>
                    )}
                    {state.materialError && (
                      <div style={{ color: 'var(--accent-anime-text)' }}>
                        {state.materialError}
                      </div>
                    )}
                  </div>
                )}

                {/* 数据与系统 */}
                {settingsSection === 'bangumi' && (
                  <div className="space-y-3.5 text-xs">
                    <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold">账号同步</span>
                        <span style={{ color: state.hasBangumiToken ? 'var(--status-success)' : 'var(--text-muted)' }}>
                          {state.hasBangumiToken ? '已连接' : '仅公开收藏'}
                        </span>
                      </div>
                      {bgmConfigHint && (
                        <div
                          className="px-2.5 py-1.5 rounded-[8px] font-medium"
                          style={{ background: 'var(--ctrl-bg)', color: 'var(--accent-spark)' }}
                        >
                          {bgmConfigHint}
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={bgmUserInput}
                          onChange={(e) => setBgmUserInput(e.target.value)}
                          placeholder="用户名 / UID"
                          className="px-2.5 py-1.5 rounded-[8px] border "
                          style={{
                            background: 'var(--ctrl-bg)',
                            borderColor: 'var(--card-border)',
                            color: 'var(--text-main)'
                          }}
                        />
                        <input
                          type="password"
                          value={bgmTokenInput}
                          onChange={(e) => setBgmTokenInput(e.target.value)}
                          placeholder={state.hasBangumiToken ? '已保存' : 'Access Token（可选）'}
                          className="px-2.5 py-1.5 rounded-[8px] border "
                          style={{
                            background: 'var(--ctrl-bg)',
                            borderColor: 'var(--card-border)',
                            color: 'var(--text-main)'
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>同步分类</span>
                        {SYNC_TYPE_OPTIONS.map((opt) => {
                          const active = state.bangumiSyncTypes.includes(opt.id)
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => toggleSyncType(opt.id)}
                              className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                              style={{
                                background: active ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: active ? '#fff' : 'var(--text-sub)'
                              }}
                            >
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void window.reminnote.saveBangumiConfig({
                              username: bgmUserInput,
                              token: bgmTokenInput || undefined,
                              syncTypes: state.bangumiSyncTypes
                            })
                            setBgmTokenInput('')
                            if (bgmUserInput.trim() || bgmTokenInput.trim() || state.hasBangumiToken) {
                              setBgmConfigHint(null)
                            }
                          }}
                          className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                          style={{ background: 'var(--accent-anime)' }}
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          disabled={bgmSyncing}
                          onClick={() => void handleSyncWatching()}
                          className="ctrl-btn px-3 py-1.5 font-semibold disabled:opacity-60"
                        >
                          {bgmSyncing ? '同步中…' : '立即同步'}
                        </button>
                        {state.hasBangumiToken && (
                          <button
                            type="button"
                            onClick={() =>
                              void window.reminnote.saveBangumiConfig({
                                username: bgmUserInput,
                                clearToken: true
                              })
                            }
                            className="ctrl-btn px-3 py-1.5 font-semibold"
                          >
                            清除 Token
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openExternalUrl('https://next.bgm.tv/demo/access-token')}
                          className="ctrl-btn px-2.5 py-1.5 font-semibold flex items-center gap-1 ml-auto"
                        >
                          <ExternalLink size={12} strokeWidth={1.75} />
                          获取 Token
                        </button>
                      </div>
                      {state.bangumiSyncProgress && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold truncate">{state.bangumiSyncProgress.stage}</span>
                            <span className="tabular shrink-0" style={{ color: 'var(--text-sub)' }}>
                              {state.bangumiSyncProgress.percent}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--ctrl-bg)' }}>
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${state.bangumiSyncProgress.percent}%`,
                                background: state.bangumiSyncProgress.active
                                  ? 'var(--accent-spark)'
                                  : state.bangumiSyncProgress.percent >= 100
                                    ? 'var(--status-success)'
                                    : 'var(--accent-anime)'
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2">
                      <div className="text-[13px] font-semibold">外部播放器 (Kazumi)</div>
                      <div className="flex items-center gap-2">
                        <code
                          className="flex-1 px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {!state.kazumiPath
                            ? '未配置（网页打开）'
                            : state.kazumiPath.startsWith('msix:')
                              ? `MSIX · ${state.kazumiPath.slice(5)}`
                              : state.kazumiPath}
                        </code>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.detectKazumiPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          识别
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.pickKazumiPath()}
                          className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                        >
                          选择
                        </button>
                        {state.kazumiPath && (
                          <button
                            type="button"
                            onClick={() => void window.reminnote.clearKazumiPath()}
                            className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setDesktopProxyExpanded((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="text-[13px] font-semibold">自定义反代</span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{
                              background: hasDesktopProxy ? 'var(--accent-anime-soft)' : 'var(--ctrl-bg)',
                              color: hasDesktopProxy ? 'var(--accent-anime-text)' : 'var(--text-muted)'
                            }}
                          >
                            {hasDesktopProxy ? '已配置' : '默认直连'}
                          </span>
                          {desktopProxyExpanded ? (
                            <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                          ) : (
                            <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                          )}
                        </span>
                      </button>

                      {desktopProxyExpanded && (
                        <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--card-border)' }}>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            <input
                              type="url"
                              value={proxyApiDraft}
                              onChange={(e) => setProxyApiDraft(e.target.value)}
                              placeholder="API 反代 https://.../bgm-api"
                              className="px-2.5 py-1.5 rounded-[8px] border "
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyWebDraft}
                              onChange={(e) => setProxyWebDraft(e.target.value)}
                              placeholder="网页反代 https://.../bgm"
                              className="px-2.5 py-1.5 rounded-[8px] border "
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyImgDraft}
                              onChange={(e) => setProxyImgDraft(e.target.value)}
                              placeholder="封面反代 https://.../bgm-img"
                              className="px-2.5 py-1.5 rounded-[8px] border "
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <input
                              type="url"
                              value={proxyMapDraft}
                              onChange={(e) => setProxyMapDraft(e.target.value)}
                              placeholder="放送表反代 https://.../schedule-map"
                              className="px-2.5 py-1.5 rounded-[8px] border "
                              style={{
                                background: 'var(--ctrl-bg)',
                                borderColor: 'var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void window.reminnote.saveEndpointsConfig({}).then(() => {
                                  setProxyApiDraft('')
                                  setProxyWebDraft('')
                                  setProxyImgDraft('')
                                  setProxyMapDraft('')
                                  setHasDesktopProxy(false)
                                })
                              }}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              恢复默认
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void window.reminnote
                                  .saveEndpointsConfig({
                                    bangumiApiProxyBase: proxyApiDraft,
                                    bangumiWebProxyBase: proxyWebDraft,
                                    bangumiImgProxyPrefix: proxyImgDraft,
                                    bangumiScheduleMapUrl: proxyMapDraft
                                  })
                                  .then((saved) => {
                                    setProxyApiDraft(saved.bangumiApiProxyBase || '')
                                    setProxyWebDraft(saved.bangumiWebProxyBase || '')
                                    setProxyImgDraft(saved.bangumiImgProxyPrefix || '')
                                    setProxyMapDraft(saved.bangumiScheduleMapUrl || '')
                                    setHasDesktopProxy(
                                      Boolean(
                                        saved.bangumiApiProxyBase ||
                                          saved.bangumiWebProxyBase ||
                                          saved.bangumiImgProxyPrefix ||
                                          saved.bangumiScheduleMapUrl
                                      )
                                    )
                                  })
                              }}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-anime)' }}
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {settingsSection === 'data' && (
                  <div className="space-y-3">
                    <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2.5 text-xs">
                      <div className="flex justify-between items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>开机自启</span>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.setAutoLaunch(!state.autoLaunch)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{
                            background: state.autoLaunch ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                            color: state.autoLaunch ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.autoLaunch ? '已开启' : '未开启'}
                        </button>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>快录热键</span>
                        <span className="tabular font-semibold">
                          {state.hotkey}（{state.hotkeyRegistered ? '已注册' : '被占用'}）
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2">
                        <span style={{ color: 'var(--text-sub)' }}>自动备份</span>
                        <span className="tabular font-semibold">
                          {state.backupInfo.count} 份
                          {state.backupInfo.lastBackupFile ? ` · ${state.backupInfo.lastBackupFile}` : ''}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div style={{ color: 'var(--text-sub)' }}>数据目录</div>
                        <code
                          className="block px-2 py-1 rounded break-all"
                          style={{ background: 'var(--ctrl-bg)' }}
                        >
                          {state.dataDir}
                        </code>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void window.reminnote.runBackupNow()}
                          className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                          style={{ background: 'var(--accent-spark)' }}
                        >
                          立即备份
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('data')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          数据
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('notes')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          笔记
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('attachments')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          附件
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.openFolder('backups')}
                          className="ctrl-btn px-3 py-1.5 font-semibold"
                        >
                          备份
                        </button>
                      </div>
                    </div>

                    {/* 可折叠：本地 HTTP 接口 */}
                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setBridgeExpanded((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 font-semibold text-[13px]">
                          <Link2 size={14} strokeWidth={2} style={{ color: 'var(--accent-task-text)' }} />
                          本地 HTTP 接口
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular"
                            style={{
                              background: state.localBridge.running
                                ? 'rgba(16,185,129,0.16)'
                                : state.localBridge.error
                                  ? 'var(--accent-urgent-soft)'
                                  : 'var(--ctrl-bg)',
                              color: state.localBridge.running
                                ? 'var(--status-success)'
                                : state.localBridge.error
                                  ? 'var(--accent-urgent-text)'
                                  : 'var(--text-muted)'
                            }}
                          >
                            {state.localBridge.running
                              ? `:${state.localBridge.port}`
                              : state.localBridge.error
                                ? '异常'
                                : '未启用'}
                          </span>
                          {bridgeExpanded ? (
                            <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                          ) : (
                            <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                          )}
                        </span>
                      </button>

                      {bridgeExpanded && (
                        <div className="space-y-3 pt-1 border-t" style={{ borderColor: 'var(--card-border)' }}>
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: 'var(--text-sub)' }}>状态</span>
                            <button
                              type="button"
                              onClick={() =>
                                void window.reminnote.setLocalBridgeConfig({
                                  enabled: !state.localBridge.enabled
                                })
                              }
                              className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                              style={{
                                background: state.localBridge.enabled ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: state.localBridge.enabled ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {state.localBridge.enabled ? '已启用' : '已关闭'}
                            </button>
                          </div>
                          {state.localBridge.error && (
                            <div
                              className="px-2.5 py-1.5 rounded-[8px]"
                              style={{
                                background: 'var(--accent-urgent-soft)',
                                color: 'var(--accent-urgent-text)'
                              }}
                            >
                              {state.localBridge.error}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <span style={{ color: 'var(--text-sub)' }}>端口</span>
                            <input
                              type="number"
                              min={1024}
                              max={65535}
                              value={bridgePortDraft}
                              onChange={(e) => setBridgePortDraft(e.target.value)}
                              className="w-24 px-2 py-1 rounded-[7px] tabular "
                              style={{
                                background: 'var(--ctrl-bg)',
                                border: '1px solid var(--card-border)',
                                color: 'var(--text-main)'
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const p = Number(bridgePortDraft)
                                if (Number.isInteger(p) && p >= 1024 && p <= 65535) {
                                  void window.reminnote.setLocalBridgeConfig({ port: p })
                                }
                              }}
                              className="ctrl-btn px-2.5 py-1 font-semibold"
                            >
                              应用
                            </button>
                          </div>
                          <div className="space-y-1">
                            <div style={{ color: 'var(--text-sub)' }}>Bearer Token</div>
                            <div className="flex items-center gap-2">
                              <code
                                className="flex-1 px-2 py-1 rounded break-all tabular"
                                style={{ background: 'var(--ctrl-bg)' }}
                              >
                                {state.localBridge.token
                                  ? showBridgeToken
                                    ? state.localBridge.token
                                    : `${state.localBridge.token.slice(0, 6)}••••••••••••••••${state.localBridge.token.slice(-4)}`
                                  : '启用后生成'}
                              </code>
                              {state.localBridge.token && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setShowBridgeToken((v) => !v)}
                                    className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                                    title={showBridgeToken ? '隐藏' : '显示'}
                                  >
                                    {showBridgeToken ? <EyeOff size={12} /> : <Eye size={12} />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(state.localBridge.token).then(() => {
                                        setBridgeCopied(true)
                                        setTimeout(() => setBridgeCopied(false), 1800)
                                      })
                                    }}
                                    className="ctrl-btn px-2.5 py-1 flex items-center gap-1 font-semibold shrink-0"
                                  >
                                    <Copy size={12} />
                                    {bridgeCopied ? '已复制' : '复制'}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => void window.reminnote.regenerateLocalBridgeToken()}
                                className="ctrl-btn px-2.5 py-1 font-semibold shrink-0"
                              >
                                重置
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
    </>
  )
}
