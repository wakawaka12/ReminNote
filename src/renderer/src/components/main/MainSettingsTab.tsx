import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Cookie,
  Copy,
  Database,
  Eye,
  EyeOff,
  FolderOpen,
  Gauge,
  Palette,
  RefreshCw,
  Sparkles,
  Tv
} from 'lucide-react'
import type { PetScale, WidgetMode } from '@shared/types'
import type { SettingsSection } from './constants'
import { GlassTimePicker } from '../GlassControls'
import { SettingsSubPanels } from './SettingsSubPanels'
import type { MainSettingsTabProps } from './tabProps'

export function MainSettingsTab(props: MainSettingsTabProps): React.JSX.Element {
  const {
    state, settingsSection, setSettingsSection, syncUrlDraft, setSyncUrlDraft,
    syncTokenDraft, setSyncTokenDraft, webdavUrlDraft, setWebdavUrlDraft,
    webdavUserDraft, setWebdavUserDraft, webdavPassDraft, setWebdavPassDraft,
    showSyncToken, setShowSyncToken, syncPairCopied, setSyncPairCopied,
    showDebugTools, setShowDebugTools, devToolsUnlocked, setDevToolsUnlocked,
    extensionsExpanded, setExtensionsExpanded, devTapRef
  } = props

            const currentSkinName =
              state.petSkins.find((s) => s.id === state.petSkinId)?.name ?? '默认'
            const syncSummaryText = state.cloudSync.syncing
              ? '同步中…'
              : state.cloudSync.lastError
                ? '同步异常'
                : state.cloudSync.enabled
                  ? state.cloudSync.lastSyncAt
                    ? `已同步 ${new Date(state.cloudSync.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
                    : '待同步'
                  : '未启用'
            const syncSummaryColor = state.cloudSync.syncing
              ? 'var(--accent-anime-text)'
              : state.cloudSync.lastError
                ? 'var(--accent-urgent-text)'
                : state.cloudSync.enabled && state.cloudSync.lastSyncAt
                  ? 'var(--status-success)'
                  : 'var(--text-muted)'
            const materialLabel =
              state.material === 'acrylic'
                ? 'Acrylic'
                : state.material === 'mica'
                  ? 'Mica'
                  : '不透明'
            const skinLabel =
              state.skin === 'mica'
                ? '晨光浅色'
                : state.skin === 'acrylic'
                  ? '深夜暗色'
                  : '暖暮夜'
            const sectionTitles: Record<Exclude<SettingsSection, 'root'>, string> = {
              pet: '桌面挂件',
              sync: '云同步',
              reminders: '提醒与免打扰',
              bangumi: 'Bangumi',
              quota: '反重力额度',
              appearance: '外观',
              data: '数据与系统'
            }

            if (settingsSection === 'root') {
              const rowBtnCls =
                'w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--ctrl-hover)] transition-colors'
              return (
                <div className="space-y-4 w-full max-w-[880px] mx-auto">
                  <h1 className="text-[16px] font-semibold">设置</h1>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                      功能与同步
                    </div>
                    <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                      <button
                        type="button"
                        onClick={() => setSettingsSection('pet')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Sparkles size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          桌面挂件
                        </span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-sub)' }}>
                          {state.widgetMode === 'pet' ? `桌宠 · ${currentSkinName}` : '悬浮球'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('sync')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Cloud size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          云同步
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: syncSummaryColor }}>
                          {syncSummaryText}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('reminders')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Bell size={15} strokeWidth={1.9} style={{ color: 'var(--accent-task-text)' }} />
                          提醒与免打扰
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                          换日 {String(state.dayBoundaryHour).padStart(2, '0')}:00 ·{' '}
                          {state.allDayReminderIntervalHours > 0 ? `${state.allDayReminderIntervalHours}h` : '关'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('bangumi')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Tv size={15} strokeWidth={1.9} style={{ color: 'var(--accent-anime-text)' }} />
                          Bangumi
                        </span>
                        <span
                          className="flex items-center gap-1 text-xs"
                          style={{
                            color: state.hasBangumiToken
                              ? 'var(--status-success)'
                              : state.bangumiUsername.trim()
                                ? 'var(--text-sub)'
                                : 'var(--text-muted)'
                          }}
                        >
                          {state.hasBangumiToken
                            ? '已连接'
                            : state.bangumiUsername.trim()
                              ? '已绑定'
                              : '未配置'}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                      外观与系统
                    </div>
                    <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                      <button
                        type="button"
                        onClick={() => setSettingsSection('appearance')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Palette size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                          外观
                        </span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-sub)' }}>
                          {materialLabel} · {skinLabel}
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettingsSection('data')}
                        className={rowBtnCls}
                        style={{ borderColor: 'var(--card-border)' }}
                      >
                        <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                          <Database size={15} strokeWidth={1.9} style={{ color: 'var(--accent-task-text)' }} />
                          数据与系统
                        </span>
                        <span className="flex items-center gap-1 text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                          {state.autoLaunch ? '自启开 · ' : ''}备份 {state.backupInfo.count} 份
                          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 扩展功能（检测到 CLI 或已启用时直接展开，否则默认折叠） */}
                  {(() => {
                    const quotaReady = state.agyQuota.cliAvailable || state.agyQuota.enabled
                    const showQuotaRow = quotaReady || extensionsExpanded
                    return (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
                          扩展功能
                        </div>
                        <div className="glass-card divide-y overflow-hidden" style={{ borderColor: 'var(--card-border)' }}>
                          {!quotaReady && (
                            <button
                              type="button"
                              onClick={() => setExtensionsExpanded((v) => !v)}
                              className={rowBtnCls}
                              style={{ borderColor: 'var(--card-border)' }}
                            >
                              <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                                <Gauge size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                                扩展工具
                              </span>
                              <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                可选
                                {extensionsExpanded ? (
                                  <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                                ) : (
                                  <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                                )}
                              </span>
                            </button>
                          )}
                          {showQuotaRow && (
                            <button
                              type="button"
                              onClick={() => setSettingsSection('quota')}
                              className={rowBtnCls}
                              style={{ borderColor: 'var(--card-border)' }}
                            >
                              <span className="flex items-center gap-2.5 text-[13px] font-semibold">
                                <Gauge size={15} strokeWidth={1.9} style={{ color: 'var(--accent-spark-text)' }} />
                                反重力额度
                              </span>
                              <span
                                className="flex items-center gap-1 text-xs"
                                style={{
                                  color: state.agyQuota.enabled
                                    ? state.agyQuota.antigravityRunning
                                      ? 'var(--status-success)'
                                      : 'var(--text-sub)'
                                    : 'var(--text-muted)'
                                }}
                              >
                                {state.agyQuota.enabled
                                  ? state.agyQuota.antigravityRunning
                                    ? '运行中'
                                    : '待机'
                                  : '已关闭'}
                                <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })()}

                  {/* 调试与诊断（正式版默认隐藏，连点底栏版本号 5 次解锁） */}
                  {devToolsUnlocked && (
                    <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setShowDebugTools((v) => !v)}
                        className="w-full flex items-center justify-between text-left cursor-pointer"
                      >
                        <span className="text-[13px] font-semibold">调试与诊断</span>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {showDebugTools ? '收起 ▲' : '展开 ▼'}
                        </span>
                      </button>
                      {showDebugTools && (
                        <>
                          <div className="text-xs tabular" style={{ color: 'var(--text-sub)' }}>
                            全屏：{state.lastFullscreen.label} · 免打扰：
                            {state.inQuietHours ? `${state.quietStart}–${state.quietEnd}` : '关'}
                            {state.deferredAlerts.length > 0 ? ` · 排队 ${state.deferredAlerts.length}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('anime', 0)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-anime)' }}
                            >
                              触发新番气泡
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('task', 0)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-task)' }}
                            >
                              触发任务气泡
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.setSideOpen(!state.sideOpen)}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              {state.sideOpen ? '收起侧边小窗' : '展开侧边小窗'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.toggleCapture()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              打开快录浮窗
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.checkFullscreenNow()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              检测全屏状态
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.triggerAlert('anime', 5)}
                              className="px-3 py-1.5 rounded-[8px] font-semibold text-white cursor-pointer"
                              style={{ background: 'var(--accent-spark)' }}
                            >
                              {state.pendingDelaySec > 0
                                ? `${state.pendingDelaySec}s 后触发`
                                : '5s 延迟测试'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void window.reminnote.clearAlerts()}
                              className="ctrl-btn px-3 py-1.5 font-semibold"
                            >
                              恢复静息态
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const now = Date.now()
                        if (now - devTapRef.current.ts > 2000) {
                          devTapRef.current = { count: 1, ts: now }
                        } else {
                          devTapRef.current.count += 1
                          devTapRef.current.ts = now
                        }
                        if (devTapRef.current.count >= 5) {
                          devTapRef.current = { count: 0, ts: 0 }
                          setDevToolsUnlocked((v) => !v)
                        }
                      }}
                      className="text-[11px] tabular opacity-50 hover:opacity-80 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      ReminNote 2.5
                    </button>
                  </div>
                </div>
              )
            }

            return (
              <div className="space-y-4 w-full max-w-[880px] mx-auto">
                {/* 二级页统一返回头 */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="返回设置主页"
                    onClick={() => setSettingsSection('root')}
                    className="ctrl-btn h-7 px-2 flex items-center gap-0.5 text-xs font-semibold shrink-0"
                  >
                    <ChevronLeft size={14} strokeWidth={2} />
                    设置
                  </button>
                  <h1 className="text-[15px] font-semibold">{sectionTitles[settingsSection]}</h1>
                </div>

                {/* 桌面挂件 */}
                {settingsSection === 'pet' && (
                  <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-sub)' }}>
                        形态
                      </span>
                      <div className="flex items-center gap-1.5 text-xs">
                        {([
                          ['bubble', '悬浮球'],
                          ['pet', '桌宠']
                        ] as [WidgetMode, string][]).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void window.reminnote.setWidgetMode(m)}
                            className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.widgetMode === m ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                              color: state.widgetMode === m ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[10px] text-xs"
                      style={{ background: 'var(--ctrl-bg)' }}
                    >
                      <div className="flex flex-wrap items-center gap-3 tabular">
                        <span>
                          好感 <strong>Lv.{state.petProfile.affectionLevel}</strong>
                          <span className="ml-1" style={{ color: 'var(--text-muted)' }}>
                            ({state.petProfile.affectionXp} XP)
                          </span>
                        </span>
                        <span>
                          零食 <strong>{state.petProfile.snacks}</strong>
                        </span>
                        <span>
                          陪伴 <strong>{state.petProfile.companionDays}</strong> 天
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void window.reminnote.petFeed()}
                        className={`ctrl-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 ${
                          state.petProfile.snacks <= 0 ? 'opacity-55' : ''
                        }`}
                        data-tip="完成待办 +1 · 闪念 +1 · 追番 +2"
                      >
                        <Cookie size={12} strokeWidth={2.2} />
                        投喂
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span style={{ color: 'var(--text-sub)' }}>体型</span>
                        {([
                          ['sm', '小'],
                          ['md', '中'],
                          ['lg', '大']
                        ] as [PetScale, string][]).map(([sc, label]) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => void window.reminnote.setPetScale(sc)}
                            className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                            style={{
                              background: state.petScale === sc ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                              color: state.petScale === sc ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {state.petSkins.find((s) => s.id === state.petSkinId)?.hasWalkSheet && (
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setPetPrefs({ patrolEnabled: !state.petPatrolEnabled })
                          }
                          className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.petPatrolEnabled ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                            color: state.petPatrolEnabled ? 'var(--accent-task-text)' : 'var(--text-muted)'
                          }}
                        >
                          巡逻：{state.petPatrolEnabled ? '开' : '关'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setPetPrefs({ chatterEnabled: !state.petChatterEnabled })
                        }
                        className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                        style={{
                          background: state.petChatterEnabled ? 'var(--accent-spark-soft)' : 'var(--ctrl-bg)',
                          color: state.petChatterEnabled ? 'var(--accent-spark-text)' : 'var(--text-muted)'
                        }}
                      >
                        闲聊：{state.petChatterEnabled ? '开' : '关'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setPetPrefs({
                            contextAwareEnabled: !state.petContextAwareEnabled
                          })
                        }
                        className="px-2.5 py-1 rounded-[8px] font-semibold cursor-pointer"
                        style={{
                          background: state.petContextAwareEnabled
                            ? 'var(--accent-anime-soft)'
                            : 'var(--ctrl-bg)',
                          color: state.petContextAwareEnabled
                            ? 'var(--accent-anime-text)'
                            : 'var(--text-muted)'
                        }}
                      >
                        场景感知：{state.petContextAwareEnabled ? '开' : '关'}
                      </button>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span style={{ color: 'var(--text-sub)' }}>
                          皮肤（{state.petSkins.length}）
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void window.reminnote.reloadPetSkins()}
                            className="ctrl-btn px-2 py-1 text-xs flex items-center gap-1"
                          >
                            <RefreshCw size={11} strokeWidth={2} />
                            刷新
                          </button>
                          <button
                            type="button"
                            onClick={() => void window.reminnote.openFolder('pets')}
                            className="ctrl-btn px-2 py-1 text-xs flex items-center gap-1"
                          >
                            <FolderOpen size={11} strokeWidth={2} />
                            目录
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {state.petSkins.map((s) => {
                          const active = s.id === state.petSkinId
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => void window.reminnote.setPetSkin(s.id)}
                              className="p-2 rounded-[10px] flex items-center gap-2.5 text-left cursor-pointer transition-all"
                              style={{
                                background: active ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                                border: active
                                  ? '1px solid var(--accent-task)'
                                  : '1px solid var(--card-border)'
                              }}
                            >
                              <div
                                className="w-11 h-11 rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center"
                                style={{ background: 'rgba(255,255,255,0.06)' }}
                              >
                                {s.avatarUrl ? (
                                  <img
                                    src={s.avatarUrl}
                                    alt={s.name}
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <span
                                    className="text-[14px] font-semibold"
                                    style={{ color: 'var(--accent-task-text)' }}
                                  >
                                    {s.name.slice(0, 1)}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[12px] font-semibold truncate">{s.name}</div>
                                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                  {s.subtitle || (s.source === 'user' ? '自定义' : '内置')}
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* 云同步 */}
                {settingsSection === 'sync' && (
                  <div className="glass-card bar-left bar-anime p-4 pl-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-xs font-semibold"
                        style={{
                          background: state.cloudSync.syncing
                            ? 'var(--accent-anime-soft)'
                            : state.cloudSync.lastError
                              ? 'var(--accent-urgent-soft)'
                              : state.cloudSync.enabled && state.cloudSync.lastSyncAt
                                ? 'rgba(16,185,129,0.16)'
                                : 'var(--ctrl-bg)',
                          color: syncSummaryColor
                        }}
                      >
                        {syncSummaryText}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setCloudSyncConfig({
                            enabled: !state.cloudSync.enabled,
                            mode: state.cloudSync.mode,
                            serverUrl: syncUrlDraft,
                            token: syncTokenDraft,
                            webdavUrl: webdavUrlDraft,
                            webdavUsername: webdavUserDraft,
                            webdavPassword: webdavPassDraft
                          })
                        }
                        className="px-2.5 py-1 rounded-[8px] text-xs font-semibold cursor-pointer"
                        style={{
                          background: state.cloudSync.enabled ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                          color: state.cloudSync.enabled ? '#fff' : 'var(--text-main)'
                        }}
                      >
                        {state.cloudSync.enabled ? '已启用' : '已关闭'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      {([
                        ['webdav', 'WebDAV'],
                        ['server', '自建服务器']
                      ] as ['webdav' | 'server', string][]).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => void window.reminnote.setCloudSyncConfig({ mode: m })}
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.cloudSync.mode === m ? 'var(--accent-anime-soft)' : 'var(--ctrl-bg)',
                            color: state.cloudSync.mode === m ? 'var(--accent-anime-text)' : 'var(--text-sub)'
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {state.cloudSync.lastError && (
                      <div
                        className="px-2.5 py-1.5 rounded-[8px] text-xs"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        {state.cloudSync.lastError}
                      </div>
                    )}

                    {state.cloudSync.mode === 'webdav' ? (
                      <div className="grid gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>WebDAV 地址</span>
                          <input
                            type="text"
                            value={webdavUrlDraft}
                            onChange={(e) => setWebdavUrlDraft(e.target.value)}
                            placeholder="https://dav.jianguoyun.com/dav/ReminNote"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] "
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>账号</span>
                          <input
                            type="text"
                            value={webdavUserDraft}
                            onChange={(e) => setWebdavUserDraft(e.target.value)}
                            placeholder="账号"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] "
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>应用密码</span>
                          <input
                            type={showSyncToken ? 'text' : 'password'}
                            value={webdavPassDraft}
                            onChange={(e) => setWebdavPassDraft(e.target.value)}
                            placeholder="应用密码"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] "
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowSyncToken((v) => !v)}
                            className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                          >
                            {showSyncToken ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>服务器地址</span>
                          <input
                            type="text"
                            value={syncUrlDraft}
                            onChange={(e) => setSyncUrlDraft(e.target.value)}
                            placeholder="https://sync.example.com/reminnote-sync"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] "
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-20 shrink-0" style={{ color: 'var(--text-sub)' }}>Bearer Token</span>
                          <input
                            type={showSyncToken ? 'text' : 'password'}
                            value={syncTokenDraft}
                            onChange={(e) => setSyncTokenDraft(e.target.value)}
                            placeholder="SYNC_TOKEN"
                            className="flex-1 min-w-[200px] px-2 py-1 rounded-[7px] tabular "
                            style={{
                              background: 'var(--ctrl-bg)',
                              border: '1px solid var(--card-border)',
                              color: 'var(--text-main)'
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowSyncToken((v) => !v)}
                            className="ctrl-btn px-2 py-1 flex items-center gap-1 shrink-0"
                          >
                            {showSyncToken ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          void window.reminnote.setCloudSyncConfig({
                            mode: state.cloudSync.mode,
                            serverUrl: syncUrlDraft,
                            token: syncTokenDraft,
                            webdavUrl: webdavUrlDraft,
                            webdavUsername: webdavUserDraft,
                            webdavPassword: webdavPassDraft
                          })
                        }
                        className="ctrl-btn px-2.5 py-1 font-semibold"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        disabled={state.cloudSync.syncing || !state.cloudSync.enabled}
                        onClick={() => void window.reminnote.runCloudSyncNow()}
                        className="px-2.5 py-1 rounded-[8px] font-semibold text-white cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--accent-anime)' }}
                      >
                        {state.cloudSync.syncing ? '同步中…' : '立即同步'}
                      </button>
                      {((state.cloudSync.mode === 'server' && state.cloudSync.token) ||
                        (state.cloudSync.mode === 'webdav' &&
                          state.cloudSync.webdavUrl &&
                          state.cloudSync.webdavUsername &&
                          state.cloudSync.webdavPassword)) && (
                        <button
                          type="button"
                          onClick={() => {
                            void window.reminnote.getCloudSyncPairingCode().then((code) => {
                              if (!code) return
                              return navigator.clipboard.writeText(code).then(() => {
                                setSyncPairCopied(true)
                                setTimeout(() => setSyncPairCopied(false), 2000)
                              })
                            })
                          }}
                          className="ctrl-btn px-2.5 py-1 flex items-center gap-1 font-semibold"
                        >
                          <Copy size={12} />
                          {syncPairCopied ? '已复制' : '复制配对码'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 提醒与免打扰 */}
                {settingsSection === 'reminders' && (
                  <div className="space-y-3">
                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                          熬夜换日
                        </span>
                        <div className="flex items-center gap-1.5">
                          {[0, 3, 4, 5].map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => void window.reminnote.setDayBoundaryHour(h)}
                              className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                              style={{
                                background: state.dayBoundaryHour === h ? 'var(--accent-task)' : 'var(--ctrl-bg)',
                                color: state.dayBoundaryHour === h ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {String(h).padStart(2, '0')}:00
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--card-border)' }}>
                        <span className="font-semibold" style={{ color: 'var(--text-sub)' }}>
                          全天复提醒
                        </span>
                        <div className="flex items-center gap-1.5">
                          {([
                            [0, '关闭'],
                            [2, '2h'],
                            [3, '3h'],
                            [4, '4h']
                          ] as [0 | 2 | 3 | 4, string][]).map(([h, label]) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() =>
                                void window.reminnote.setAllDayReminderConfig({ intervalHours: h })
                              }
                              className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                              style={{
                                background:
                                  state.allDayReminderIntervalHours === h
                                    ? 'var(--accent-task)'
                                    : 'var(--ctrl-bg)',
                                color:
                                  state.allDayReminderIntervalHours === h ? '#fff' : 'var(--text-main)'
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
                          onClick={() =>
                            void window.reminnote.setAllDayReminderConfig({
                              evePreviewEnabled: !state.allDayEvePreviewEnabled
                            })
                          }
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.allDayEvePreviewEnabled
                              ? 'var(--accent-spark-soft)'
                              : 'var(--ctrl-bg)',
                            color: state.allDayEvePreviewEnabled
                              ? 'var(--accent-spark-text)'
                              : 'var(--text-muted)'
                          }}
                        >
                          {state.allDayEvePreviewEnabled ? '开' : '关'}
                        </button>
                      </div>
                    </div>

                    <div className="glass-card bar-left bar-task p-4 pl-5 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">免打扰</span>
                        <button
                          type="button"
                          onClick={() =>
                            void window.reminnote.setQuietHours({
                              enabled: !state.quietEnabled,
                              start: state.quietStart,
                              end: state.quietEnd
                            })
                          }
                          className="px-3 py-1 rounded-[8px] font-semibold cursor-pointer"
                          style={{
                            background: state.quietEnabled ? 'var(--accent-spark)' : 'var(--ctrl-bg)',
                            color: state.quietEnabled ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {state.quietEnabled ? '已开启' : '已关闭'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 tabular">
                          <span style={{ color: 'var(--text-sub)' }}>开始</span>
                          <GlassTimePicker
                            value={state.quietStart}
                            onChange={(start) =>
                              void window.reminnote.setQuietHours({
                                enabled: state.quietEnabled,
                                start,
                                end: state.quietEnd
                              })
                            }
                            tip="免打扰开始时间"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 tabular">
                          <span style={{ color: 'var(--text-sub)' }}>结束</span>
                          <GlassTimePicker
                            value={state.quietEnd}
                            onChange={(end) =>
                              void window.reminnote.setQuietHours({
                                enabled: state.quietEnabled,
                                start: state.quietStart,
                                end
                              })
                            }
                            tip="免打扰结束时间"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                <SettingsSubPanels {...props} />
              </div>
  )
}
