import {
  Cookie,
  Footprints,
  LayoutGrid,
  MessageSquare,
  Minimize2,
  PanelLeft,
  PanelRight,
  PenLine,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { AppState } from '@shared/types'

export function PetMenuView({ state }: { state: AppState }): React.JSX.Element {
  const isPetMode = state.widgetMode === 'pet'
  const curSkin =
    state.petSkins.find((s) => s.id === state.petSkinId) ?? state.petSkins[0] ?? null
  // 若当前选中皮肤在第 5~7 位（第二梯队），自动将其置于第 4 格确保速切栏可见
  const quickSkins = (() => {
    const first4 = state.petSkins.slice(0, 4)
    if (curSkin && !first4.some((s) => s.id === curSkin.id)) {
      return [...state.petSkins.slice(0, 3), curSkin]
    }
    return first4
  })()
  const isDocked = state.petDock === 'left' || state.petDock === 'right'
  const hasPeek = Boolean(curSkin?.states.peek_left || curSkin?.states.peek_right)
  const hasWalk = Boolean(curSkin?.hasWalkSheet)
  const noSnacks = state.petProfile.snacks <= 0

  return (
    <div
      className={`w-full h-full p-2.5 flex flex-col justify-between overflow-hidden select-none ${
        state.material === 'none' ? 'glass-surface rounded-[14px]' : 'native-bubble-glass'
      }`}
    >
      {/* 头部：角色名/悬浮球标题 + 最多 4 头像一键切换 AI 娘 */}
      <div className="space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate">
              {isPetMode ? (curSkin?.name ?? '桌宠') : '切换 AI 娘'}
            </div>
            {isPetMode && (
              <div className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                Lv.{state.petProfile.affectionLevel} · 零食 {state.petProfile.snacks}
              </div>
            )}
          </div>
          {isPetMode && (
            <span
              className="px-1.5 py-0.5 rounded-full text-[10px] tabular shrink-0"
              style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
            >
              {state.petProfile.companionDays}天
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {quickSkins.map((s) => {
            const active = isPetMode && s.id === state.petSkinId
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  void window.reminnote.setPetSkin(s.id)
                  if (!isPetMode) void window.reminnote.setWidgetMode('pet')
                  window.reminnote.petCloseMenu()
                }}
                className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
                style={{
                  background: 'var(--ctrl-bg)',
                  border: active ? '2px solid var(--accent-task)' : '1px solid var(--card-border)'
                }}
                data-tip={isPetMode ? s.name : `切换为 ${s.name}`}
              >
                {s.avatarUrl ? (
                  <img src={s.avatarUrl} alt={s.name} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--accent-task-text)' }}>
                    {s.name.slice(0, 1)}
                  </span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.openMainWindow('settings')
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:opacity-80"
            style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
            data-tip="更多皮肤与设置"
          >
            <Plus size={14} strokeWidth={2.2} />
          </button>
        </div>
      </div>

      <div className="h-[1px] shrink-0" style={{ background: 'var(--card-border)' }} />

      {/* 固定紧凑操作项（永不动态改高，避免 Win11 Acrylic 闪烁或裁切） */}
      {isPetMode ? (
        <div className="flex flex-col gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.openMainWindow('schedule')
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-semibold flex items-center gap-2"
            style={{ color: 'var(--accent-task-text)' }}
          >
            <LayoutGrid size={13} strokeWidth={2} />
            打开完整窗口
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.setSideOpen(!state.sideOpen)
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <PanelRight size={13} strokeWidth={2} style={{ color: 'var(--accent-task-text)' }} />
            {state.sideOpen ? '收起侧边小窗' : '展开侧边小窗'}
          </button>

          <button
            type="button"
            onClick={() => {
              void window.reminnote.petFeed()
            }}
            className={`ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center justify-between ${
              noSnacks ? 'opacity-55' : ''
            }`}
            data-tip={noSnacks ? '暂无零食，完成待办 +1 / 闪念 +1 / 追番 +2' : '消耗 1 份零食投喂'}
          >
            <span className="flex items-center gap-2">
              <Cookie size={13} strokeWidth={2} style={{ color: 'var(--accent-anime-text)' }} />
              投喂零食
            </span>
            <span className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
              {state.petProfile.snacks}
            </span>
          </button>

          {hasWalk && (
            <button
              type="button"
              onClick={() => {
                if (state.petOnTaskbar && state.petPatrolEnabled) {
                  void window.reminnote.setPetPrefs({ patrolEnabled: false })
                  window.reminnote.petCloseMenu()
                } else {
                  void window.reminnote.petSnapToTaskbar()
                }
              }}
              className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
            >
              <Footprints size={13} strokeWidth={2} />
              {state.petOnTaskbar && state.petPatrolEnabled ? '暂停任务栏巡逻' : '去任务栏散步'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              void window.reminnote.setPetPrefs({ chatterEnabled: !state.petChatterEnabled })
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <MessageSquare size={13} strokeWidth={2} />
              玩梗闲聊气泡
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {state.petChatterEnabled ? '开' : '关'}
            </span>
          </button>

        {hasPeek ? (
          <button
            type="button"
            onClick={() => void window.reminnote.petToggleDock()}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            {isDocked ? <PanelLeft size={13} strokeWidth={2} /> : <Minimize2 size={13} strokeWidth={2} />}
            {isDocked ? '从边缘唤出' : '贴外边半藏探头'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.openMainWindow('settings')
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <Settings size={13} strokeWidth={2} />
            桌面挂件设置
          </button>
        )}

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.toggleCapture()
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <PenLine size={13} strokeWidth={2} />
            快速记录
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.setWidgetMode('bubble')
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <RefreshCw size={13} strokeWidth={2} />
            切回极简悬浮球
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.openMainWindow('schedule')
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-semibold flex items-center gap-2"
            style={{ color: 'var(--accent-task-text)' }}
          >
            <LayoutGrid size={13} strokeWidth={2} />
            打开完整窗口
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.setSideOpen(!state.sideOpen)
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <PanelRight size={13} strokeWidth={2} />
            {state.sideOpen ? '收起侧边小窗' : '展开侧边小窗'}
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.toggleCapture()
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <PenLine size={13} strokeWidth={2} />
            快速记录
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.setWidgetMode('pet')
            }}
            className="px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold flex items-center gap-2 cursor-pointer"
            style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
          >
            <Sparkles size={13} strokeWidth={2} />
            切换为 AI 娘桌宠
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.toggleCapture()
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <PenLine size={13} strokeWidth={2} />
            快速记录
          </button>

          <button
            type="button"
            onClick={() => {
              void window.reminnote.toggleMute()
              window.reminnote.petCloseMenu()
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            {state.muted ? <VolumeX size={13} strokeWidth={2} /> : <Volume2 size={13} strokeWidth={2} />}
            {state.muted ? '开启提示音' : '静音提示音'}
          </button>

          <button
            type="button"
            onClick={() => {
              window.reminnote.petCloseMenu()
              void window.reminnote.openMainWindow('settings')
            }}
            className="ctrl-btn px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-2"
          >
            <Settings size={13} strokeWidth={2} />
            桌面挂件设置
          </button>
        </div>
      )}
    </div>
  )
}
