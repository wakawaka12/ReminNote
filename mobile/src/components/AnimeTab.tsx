import { useMemo, useState } from 'react'
import {
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react'
import { computeSubReadySlot, sortAnimeList, sortBangumiCandidates } from '@shared/anime'
import type {
  AnimeCollectionStatus,
  AnimeItem,
  AnimeSortBy,
  BangumiCandidate
} from '@shared/types'
import {
  getBgmWebBase,
  fetchMobileBangumiCalendar,
  searchMobileBangumi,
  syncMobileBangumiCollections
} from '../lib/bangumi'
import { launchKazumiOrFallback } from '../lib/nativeBridge'
import { useBackHandler } from '../lib/backHandler'
import { MobileSelectButton, MobileTimePickerButton } from './MobilePickers'
import { PosterImg } from './PosterImg'

type Props = {
  animeList: AnimeItem[]
  bangumiUsername: string
  bangumiToken: string
  bangumiSyncTypes: AnimeCollectionStatus[]
  externalPlayer?: 'kazumi' | 'web'
  onUpsertBatch: (items: AnimeItem[]) => Promise<void>
  onSubscribe: (candidate: BangumiCandidate) => Promise<void>
  onWatchPlusOne: (id: string) => Promise<void>
  onTogglePin: (item: AnimeItem) => Promise<void>
  onToggleMode: (item: AnimeItem) => Promise<void>
  onUpdateAnime?: (id: string, patch: Partial<AnimeItem>) => Promise<void>
  onOpenSettings?: () => void
  onDeleteAnime: (id: string) => Promise<void>
  onOpenUrl: (url: string) => Promise<void>
  onToast: (msg: string) => void
}

type MobileAnimeTabId = 'airing' | 'backlog' | 'wish' | 'on_hold' | 'completed'

const STATUS_TABS: Array<{ id: MobileAnimeTabId; label: string }> = [
  { id: 'airing', label: '连载' },
  { id: 'backlog', label: '补番' },
  { id: 'wish', label: '想看' },
  { id: 'on_hold', label: '搁置' },
  { id: 'completed', label: '看过' }
]

const SORT_OPTIONS: Array<{ id: AnimeSortBy; label: string }> = [
  { id: 'default', label: '默认' },
  { id: 'score_desc', label: '评分高→低' },
  { id: 'rank_asc', label: '排名高→低' },
  { id: 'progress_desc', label: '进度' },
  { id: 'air_date_desc', label: '最新开播' },
  { id: 'title_asc', label: '标题' }
]

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const MOBILE_ANIME_PAGE_SIZE = 30

export function AnimeTab({
  animeList,
  bangumiUsername,
  bangumiToken,
  bangumiSyncTypes,
  externalPlayer = 'kazumi',
  onUpsertBatch,
  onSubscribe,
  onWatchPlusOne,
  onTogglePin,
  onToggleMode,
  onUpdateAnime,
  onOpenSettings,
  onDeleteAnime,
  onOpenUrl,
  onToast
}: Props) {
  const [selectedTab, setSelectedTab] = useState<MobileAnimeTabId | null>(null)
  const [sortBy, setSortBy] = useState<AnimeSortBy>('default')
  const [visibleCount, setVisibleCount] = useState(MOBILE_ANIME_PAGE_SIZE)
  const [syncing, setSyncing] = useState(false)
  const [discoverOpen, setDiscoverOpen] = useState(false)
  useBackHandler(discoverOpen, () => setDiscoverOpen(false), 70)
  const [editingAnime, setEditingAnime] = useState<AnimeItem | null>(null)
  useBackHandler(Boolean(editingAnime), () => setEditingAnime(null), 75)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [searchKey, setSearchKey] = useState('')
  const [discoverMode, setDiscoverMode] = useState<'calendar' | 'search'>('calendar')
  const [discoverList, setDiscoverList] = useState<BangumiCandidate[]>([])
  const [discoverLoading, setDiscoverLoading] = useState(false)
  const [discoverDay, setDiscoverDay] = useState<number | 'all'>(new Date().getDay())

  const tabCounts = useMemo(() => {
    const counts: Record<MobileAnimeTabId, number> = {
      airing: 0,
      backlog: 0,
      wish: 0,
      on_hold: 0,
      completed: 0
    }
    for (const a of animeList) {
      if (a.collectionStatus === 'watching') {
        if (a.mode === 'airing') counts.airing += 1
        else counts.backlog += 1
      } else if (a.collectionStatus === 'wish') {
        counts.wish += 1
      } else if (a.collectionStatus === 'on_hold') {
        counts.on_hold += 1
      } else if (a.collectionStatus === 'completed') {
        counts.completed += 1
      }
    }
    return counts
  }, [animeList])

  const effectiveTab: MobileAnimeTabId =
    selectedTab ?? (tabCounts.airing > 0 ? 'airing' : 'backlog')

  const filteredList = useMemo(() => {
    const raw = animeList.filter((a) => {
      if (effectiveTab === 'airing') return a.collectionStatus === 'watching' && a.mode === 'airing'
      if (effectiveTab === 'backlog') return a.collectionStatus === 'watching' && a.mode === 'backlog'
      return a.collectionStatus === effectiveTab
    })
    return sortAnimeList(raw, sortBy)
  }, [animeList, effectiveTab, sortBy])

  const visibleList = useMemo(
    () => filteredList.slice(0, visibleCount),
    [filteredList, visibleCount]
  )
  const remainingCount = filteredList.length - visibleList.length

  const subscribedIds = useMemo(
    () => new Set(animeList.map((a) => a.bgmSubjectId).filter(Boolean)),
    [animeList]
  )

  const handleSyncBangumi = async () => {
    if (!bangumiUsername.trim()) {
      onToast('请先在「设置」填写 Bangumi 用户名')
      return
    }
    setSyncing(true)
    try {
      const synced = await syncMobileBangumiCollections(
        bangumiUsername,
        bangumiToken,
        bangumiSyncTypes,
        animeList
      )
      await onUpsertBatch(synced)
      onToast(`已同步 ${synced.length} 条 Bangumi 收藏`)
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bangumi 同步失败')
    } finally {
      setSyncing(false)
    }
  }

  const openCalendar = async () => {
    setDiscoverOpen(true)
    setDiscoverMode('calendar')
    setDiscoverLoading(true)
    try {
      const list = await fetchMobileBangumiCalendar()
      setDiscoverList(sortBangumiCandidates(list, 'rank_asc'))
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      onToast(
        msg
          ? `加载失败（${msg}），请检查代理或在设置→Bangumi 配置反代`
          : '加载失败，请检查代理或在设置→Bangumi 配置反代'
      )
    } finally {
      setDiscoverLoading(false)
    }
  }

  const runSearch = async () => {
    if (!searchKey.trim()) return
    setDiscoverMode('search')
    setDiscoverLoading(true)
    try {
      const list = await searchMobileBangumi(searchKey)
      setDiscoverList(sortBangumiCandidates(list, 'score_desc'))
      setDiscoverDay('all')
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      onToast(
        msg
          ? `搜索失败（${msg}），请检查代理或在设置→Bangumi 配置反代`
          : '搜索失败，请检查代理或在设置→Bangumi 配置反代'
      )
    } finally {
      setDiscoverLoading(false)
    }
  }

  const handleWatch = async (item: AnimeItem) => {
    if (externalPlayer === 'kazumi') {
      const res = await launchKazumiOrFallback({
        bgmSubjectId: item.bgmSubjectId,
        title: item.title
      })
      if (res.launched) {
        if (res.fallbackCopied) onToast('已打开 Kazumi 并复制番名')
        return
      }
    }
    const webBase = getBgmWebBase()
    const targetUrl = item.bgmSubjectId
      ? `${webBase}/subject/${item.bgmSubjectId}`
      : `${webBase}/subject_search/${encodeURIComponent(item.title)}?cat=2`
    await onOpenUrl(targetUrl)
  }

  const visibleDiscover = useMemo(() => {
    if (discoverDay === 'all') return discoverList
    return discoverList.filter((c) => c.weekday === discoverDay)
  }, [discoverList, discoverDay])

  return (
    <div className="px-4 pt-3 pb-24 space-y-3.5 max-w-lg mx-auto">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">追番雷达</h1>
          <div className="text-xs mt-0.5 tabular" style={{ color: 'var(--text-sub)' }}>
            共 {animeList.length} 部
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openCalendar()}
            className="h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1 btn-press"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}
          >
            <Search size={13} />
            新番
          </button>
          <button
            type="button"
            onClick={() => void handleSyncBangumi()}
            disabled={syncing}
            className="h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1 btn-press disabled:opacity-50"
            style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            同步
          </button>
        </div>
      </div>

      {/* 分类与排序 */}
      <div className="space-y-2">
        <div className="flex p-1 rounded-xl gap-0.5 overflow-x-auto" style={{ background: 'var(--surface-subtle)' }}>
          {STATUS_TABS.map((t) => {
            const active = effectiveTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedTab(t.id)
                  setVisibleCount(MOBILE_ANIME_PAGE_SIZE)
                }}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold shrink-0 tabular flex items-center gap-1"
                style={{
                  background: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--anime)' : 'var(--text-sub)'
                }}
              >
                <span>{t.label}</span>
                <span className="opacity-70">{tabCounts[t.id]}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-sub)' }}>
          <span className="tabular">{filteredList.length} 部</span>
          <MobileSelectButton
            value={sortBy}
            options={SORT_OPTIONS}
            title="排序"
            onChange={(v) => {
              setSortBy(v)
              setVisibleCount(MOBILE_ANIME_PAGE_SIZE)
            }}
            className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold"
          />
        </div>
      </div>

      {/* 列表 */}
      {filteredList.length === 0 ? (
        <div className="card p-6 text-center space-y-3">
          <div className="text-sm" style={{ color: 'var(--text-muted)' }}>
            暂无条目
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void openCalendar()}
              className="h-9 px-3.5 rounded-xl text-xs font-semibold btn-press"
              style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
            >
              本季新番
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold btn-press"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
              >
                绑定 Bangumi
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleList.map((item) => {
            const slot = computeSubReadySlot(item.weekday, item.airTime, item.subOffsetMin)
            const ratio = item.totalEp > 0 ? Math.min(100, Math.round((item.watchedEp / item.totalEp) * 100)) : 0
            return (
              <div key={item.id} className="card p-3 flex gap-3">
                <PosterImg posterUrl={item.posterUrl} title={item.title} className="w-16 h-22" />
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[14px] font-bold leading-snug line-clamp-2">{item.title}</h3>
                      <button
                        type="button"
                        onClick={() => void onTogglePin(item)}
                        className="shrink-0 w-9 h-9 -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg"
                        style={{ color: item.pinned ? 'var(--accent)' : 'var(--text-muted)' }}
                        aria-label="置顶"
                      >
                        <Pin size={15} />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] tabular">
                      {(item.score ?? 0) > 0 && (
                        <span
                          className="px-1.5 py-0.5 rounded-md font-semibold flex items-center gap-0.5"
                          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <Star size={10} />
                          {item.score!.toFixed(1)}
                        </span>
                      )}
                      {item.rank && (
                        <span
                          className="px-1.5 py-0.5 rounded-md font-semibold"
                          style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                        >
                          #{item.rank}
                        </span>
                      )}
                      <span style={{ color: 'var(--text-sub)' }}>
                        {item.mode === 'airing' ? slot.displayHint : '老番补番'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 mt-2">
                    <div className="flex items-center justify-between text-[11px] tabular">
                      <span style={{ color: 'var(--text-sub)' }}>
                        已看 {item.watchedEp} / {item.totalEp || '?'}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>{ratio}%</span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-subtle)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${ratio}%`, background: 'var(--anime)' }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleWatch(item)}
                        className="h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1 btn-press"
                        style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
                      >
                        <Play size={12} fill="currentColor" />
                        看番
                      </button>
                      {item.watchedEp < item.totalEp && (
                        <button
                          type="button"
                          onClick={() => void onWatchPlusOne(item.id)}
                          className="h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-0.5 btn-press"
                          style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}
                        >
                          <Plus size={12} />1 集
                        </button>
                      )}
                      {item.collectionStatus === 'watching' && (
                        <button
                          type="button"
                          onClick={() => void onToggleMode(item)}
                          className="h-9 px-2.5 rounded-xl text-[11px] font-semibold btn-press"
                          style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                        >
                          {item.mode === 'airing' ? '转补番' : '转连载'}
                        </button>
                      )}
                      {onUpdateAnime && (
                        <button
                          type="button"
                          onClick={() => setEditingAnime(item)}
                          className="h-9 px-2.5 rounded-xl text-[11px] font-semibold btn-press"
                          style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                        >
                          管理
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (confirmDeleteId === item.id) {
                            setConfirmDeleteId(null)
                            void onDeleteAnime(item.id)
                          } else {
                            setConfirmDeleteId(item.id)
                            window.setTimeout(() => {
                              setConfirmDeleteId((cur) => (cur === item.id ? null : cur))
                            }, 3000)
                          }
                        }}
                        className="h-9 px-2.5 rounded-xl ml-auto text-[11px] font-semibold btn-press"
                        style={{
                          background: confirmDeleteId === item.id ? 'var(--urgent-soft)' : 'transparent',
                          color: confirmDeleteId === item.id ? 'var(--urgent)' : 'var(--text-muted)'
                        }}
                        aria-label="删除"
                      >
                        {confirmDeleteId === item.id ? '再点确认' : <Trash2 size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
          {remainingCount > 0 && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + MOBILE_ANIME_PAGE_SIZE)}
              className="w-full h-10 rounded-xl text-xs font-semibold btn-press"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text-sub)'
              }}
            >
              加载更多（剩余 {remainingCount} 部）
            </button>
          )}
        </div>
      )}

      {/* 番剧状态与排期管理弹窗 */}
      {editingAnime && onUpdateAnime && (
        <div
          className="fixed inset-0 z-[65] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setEditingAnime(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="番剧排期与状态"
            className="w-full max-w-lg rounded-t-[24px] p-4 pt-2.5 space-y-3 safe-bottom text-xs"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto" style={{ background: 'var(--border-strong)' }} />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold truncate">{editingAnime.title}</h3>
              <button
                type="button"
                onClick={() => setEditingAnime(null)}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {([
                ['watching', '在看'],
                ['wish', '想看'],
                ['on_hold', '搁置'],
                ['completed', '看过']
              ] as [AnimeCollectionStatus, string][]).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={async () => {
                    await onUpdateAnime(editingAnime.id, { collectionStatus: st })
                    setEditingAnime({ ...editingAnime, collectionStatus: st })
                    onToast(`已移至「${label}」`)
                  }}
                  className="h-9 px-3 rounded-xl font-semibold btn-press"
                  style={{
                    background: editingAnime.collectionStatus === st ? 'var(--anime)' : 'var(--surface-subtle)',
                    color: editingAnime.collectionStatus === st ? 'var(--on-anime)' : 'var(--text-sub)'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {WEEKDAY_NAMES.map((w, idx) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    void onUpdateAnime(editingAnime.id, { weekday: idx })
                    setEditingAnime({ ...editingAnime, weekday: idx })
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg font-semibold btn-press"
                  style={{
                    background: editingAnime.weekday === idx ? 'var(--anime-soft)' : 'var(--surface-subtle)',
                    color: editingAnime.weekday === idx ? 'var(--anime)' : 'var(--text-sub)'
                  }}
                >
                  {w}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span style={{ color: 'var(--text-sub)' }}>开播</span>
                <MobileTimePickerButton
                  value={/^\d{2}:\d{2}$/.test(editingAnime.airTime) ? editingAnime.airTime : '23:00'}
                  title="开播时间"
                  onChange={(v) => {
                    void onUpdateAnime(editingAnime.id, { airTime: v })
                    setEditingAnime({ ...editingAnime, airTime: v })
                  }}
                  className="h-9 px-3 rounded-xl"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] mr-0.5" style={{ color: 'var(--text-sub)' }}>
                  熟肉
                </span>
                {[0, 30, 45, 60, 90, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      void onUpdateAnime(editingAnime.id, { subOffsetMin: m })
                      setEditingAnime({ ...editingAnime, subOffsetMin: m })
                    }}
                    className="min-h-[36px] px-2 rounded-lg font-semibold tabular btn-press"
                    style={{
                      background: editingAnime.subOffsetMin === m ? 'var(--accent)' : 'var(--surface-subtle)',
                      color: editingAnime.subOffsetMin === m ? 'var(--on-accent)' : 'var(--text-sub)'
                    }}
                  >
                    +{m}m
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <span style={{ color: 'var(--text-sub)' }}>已看</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(0, editingAnime.watchedEp - 1)
                    void onUpdateAnime(editingAnime.id, { watchedEp: next })
                    setEditingAnime({ ...editingAnime, watchedEp: next })
                  }}
                  className="w-9 h-9 rounded-lg font-bold"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  -
                </button>
                <span className="tabular font-semibold min-w-[20px] text-center">{editingAnime.watchedEp}</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = editingAnime.watchedEp + 1
                    void onUpdateAnime(editingAnime.id, { watchedEp: next })
                    setEditingAnime({ ...editingAnime, watchedEp: next })
                  }}
                  className="w-9 h-9 rounded-lg font-bold"
                  style={{ background: 'var(--surface-subtle)' }}
                >
                  +
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span style={{ color: 'var(--text-sub)' }}>总集</span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={editingAnime.totalEp}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0)
                    void onUpdateAnime(editingAnime.id, { totalEp: val })
                    setEditingAnime({ ...editingAnime, totalEp: val })
                  }}
                  className="w-16 h-9 px-2 rounded-lg text-center tabular"
                  style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = !editingAnime.pinned
                    void onUpdateAnime(editingAnime.id, { pinned: next })
                    setEditingAnime({ ...editingAnime, pinned: next })
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg font-semibold"
                  style={{
                    background: editingAnime.pinned ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                    color: editingAnime.pinned ? 'var(--accent)' : 'var(--text-sub)'
                  }}
                >
                  {editingAnime.pinned ? '已置顶' : '置顶'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 当季新番 & Bangumi 搜索弹层 */}
      {discoverOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setDiscoverOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="当季新番与搜索"
            className="w-full max-w-lg rounded-t-[24px] p-4 space-y-3 safe-bottom h-[84vh] flex flex-col"
            style={{ background: 'var(--surface)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">当季新番 / 搜索</h3>
              <button
                type="button"
                onClick={() => setDiscoverOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-sub)' }}
                aria-label="关闭"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchKey}
                onChange={(e) => setSearchKey(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
                placeholder="输入番名搜索 Bangumi…"
                className="flex-1 h-10 px-3 rounded-xl text-sm"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text)' }}
              />
              <button
                type="button"
                onClick={() => void runSearch()}
                className="h-10 px-4 rounded-xl text-sm font-semibold"
                style={{ background: 'var(--anime)', color: 'var(--on-anime)' }}
              >
                搜索
              </button>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(['all', 1, 2, 3, 4, 5, 6, 0] as Array<number | 'all'>).map((d) => (
                <button
                  key={String(d)}
                  type="button"
                  onClick={() => setDiscoverDay(d)}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold shrink-0"
                  style={{
                    background: discoverDay === d ? 'var(--anime)' : 'var(--surface-subtle)',
                    color: discoverDay === d ? 'var(--on-anime)' : 'var(--text-sub)'
                  }}
                >
                  {d === 'all' ? '全部' : WEEKDAY_NAMES[d]}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {discoverLoading ? (
                <div className="py-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                  加载中…
                </div>
              ) : visibleDiscover.length === 0 ? (
                <div className="py-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                  {discoverMode === 'search' ? '未找到匹配番剧' : '该日暂无新番'}
                </div>
              ) : (
                visibleDiscover.map((c) => {
                  const exists = subscribedIds.has(c.subjectId)
                  return (
                    <div
                      key={c.subjectId}
                      className="flex items-center gap-3 p-2.5 rounded-2xl"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <PosterImg posterUrl={c.posterUrl} title={c.title} className="w-12 h-16" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate">{c.title}</div>
                        <div className="text-[11px] tabular mt-0.5" style={{ color: 'var(--text-sub)' }}>
                          {WEEKDAY_NAMES[c.weekday]}
                          {c.airTime ? ` ${c.airTime}` : ''}
                          {c.score ? ` · ★${c.score.toFixed(1)}` : ''}
                          {c.rank ? ` · #${c.rank}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={exists}
                        onClick={() => void onSubscribe(c)}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50"
                        style={{
                          background: exists ? 'var(--surface)' : 'var(--anime)',
                          color: exists ? 'var(--text-muted)' : 'var(--on-anime)'
                        }}
                      >
                        {exists ? '已订阅' : '订阅'}
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
