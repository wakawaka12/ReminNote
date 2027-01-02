import {
  ExternalLink,
  RefreshCw,
  Search,
  X
} from 'lucide-react'
import { GlassSelect } from '../GlassControls'
import { AnimePoster } from '../posters'
import {
  ANIME_PAGE_SIZE,
  ANIME_SORT_OPTIONS,
  BGM_CANDIDATE_SORT_OPTIONS,
  WEEKDAY_NAMES
} from './constants'
import type { MainAnimeTabProps } from './tabProps'

export function MainAnimeTab(props: MainAnimeTabProps): React.JSX.Element {
  const {
    state, setPage, setSettingsSection, bgmQuery, setBgmQuery, bgmMode, setBgmMode,
    setBgmResults, bgmLoading, calendarDay, setCalendarDay, bgmSortBy, setBgmSortBy,
    bgmSyncing, effectiveAnimeTab, setSelectedAnimeTab, localAnimeFilter, setLocalAnimeFilter,
    animeSortBy, setAnimeSortBy, setAnimeLimit, airingAnime, backlogAnime, wishAnime,
    onHoldAnime, completedAnime, activeTabList, visibleAnime, hiddenAnimeCount,
    visibleBgmResults, subscribedSubjectIds, renderAnimeTitle, renderScoreBadges, renderAnimeCard,
    handleSearchBangumi, handleLoadCalendar, handleSyncWatching
  } = props

  return (
            <div className="space-y-4 w-full max-w-[1400px] mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-[16px] font-semibold">追番雷达</h1>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSyncWatching()}
                    disabled={bgmSyncing || Boolean(state.bangumiSyncProgress?.active)}
                    className="px-3 py-1.5 rounded-[8px] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ background: 'var(--accent-spark)' }}
                  >
                    <RefreshCw
                      size={13}
                      strokeWidth={1.75}
                      className={bgmSyncing || state.bangumiSyncProgress?.active ? 'animate-spin' : ''}
                    />
                    {bgmSyncing || state.bangumiSyncProgress?.active ? '同步中…' : '一键同步收藏'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = state.bangumiUsername.trim()
                      void window.reminnote.openBangumiWeb(
                        trimmed ? `/anime/list/${encodeURIComponent(trimmed)}/do` : '/'
                      )
                    }}
                    className="ctrl-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                    data-tip={
                      state.bangumiUsername.trim()
                        ? '打开我的 Bangumi 在看页（优先官方，打不开自动切反代）'
                        : '打开 Bangumi 主页（优先官方，打不开自动切反代）'
                    }
                  >
                    <ExternalLink size={13} strokeWidth={1.75} />
                    打开 Bangumi
                  </button>
                </div>
              </div>

              {/* 搜番 / 本季放送工具条 */}
              <div className="glass-card bar-left bar-anime p-3 pl-4 flex flex-wrap items-center gap-2">
                <Search size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={bgmQuery}
                  onChange={(e) => setBgmQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchBangumi()
                  }}
                  placeholder="搜索 Bangumi 番剧…"
                  className="flex-1 min-w-[200px] bg-transparent text-[13px]"
                  style={{ color: 'var(--text-main)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSearchBangumi()}
                  disabled={bgmLoading}
                  className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-anime)' }}
                >
                  {bgmLoading && bgmMode === 'search' ? '搜索中…' : '搜番'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadCalendar()}
                  disabled={bgmLoading}
                  className="ctrl-btn px-3 py-1 text-xs font-semibold disabled:opacity-60"
                >
                  {bgmLoading && bgmMode === 'calendar' ? '加载中…' : '本季新番'}
                </button>
                {bgmMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      setBgmMode('none')
                      setBgmResults([])
                    }}
                    className="ctrl-btn w-7 h-7 flex items-center justify-center"
                    data-tip="收起列表"
                    aria-label="收起列表"
                  >
                    <X size={13} strokeWidth={1.75} />
                  </button>
                )}
              </div>

              {/* Bangumi 同步实时进度条 */}
              {state.bangumiSyncProgress && (
                <div className="glass-card bar-left bar-spark p-3 pl-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{state.bangumiSyncProgress.stage}</span>
                    <span className="tabular shrink-0" style={{ color: 'var(--text-sub)' }}>
                      {state.bangumiSyncProgress.syncedItems > 0
                        ? `已拉取 ${state.bangumiSyncProgress.syncedItems} 部 · `
                        : ''}
                      {state.bangumiSyncProgress.percent}%
                    </span>
                  </div>
                  <div
                    className="h-1.5 rounded-full overflow-hidden"
                    style={{ background: 'var(--ctrl-bg)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${state.bangumiSyncProgress.percent}%`,
                        background:
                          state.bangumiSyncProgress.active
                            ? 'var(--accent-spark)'
                            : state.bangumiSyncProgress.percent >= 100
                              ? 'var(--status-success)'
                              : 'var(--accent-anime)'
                      }}
                    />
                  </div>
                </div>
              )}

              {/* 搜索结果 / 本季新番列表 */}
              {bgmMode !== 'none' && (
                <section className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[13px] font-semibold">
                        {bgmMode === 'search' ? '搜索结果' : '本季每日放送'}
                      </h2>
                      {bgmMode === 'calendar' && (
                        <div className="flex flex-wrap gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => setCalendarDay('all')}
                            className="px-2 py-0.5 rounded-[6px] font-semibold cursor-pointer"
                            style={{
                              background: calendarDay === 'all' ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                              color: calendarDay === 'all' ? '#fff' : 'var(--text-main)'
                            }}
                          >
                            全部
                          </button>
                          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setCalendarDay(d)}
                              className="px-2 py-0.5 rounded-[6px] font-semibold cursor-pointer"
                              style={{
                                background: calendarDay === d ? 'var(--accent-anime)' : 'var(--ctrl-bg)',
                                color: calendarDay === d ? '#fff' : 'var(--text-main)'
                              }}
                            >
                              {WEEKDAY_NAMES[d]}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span style={{ color: 'var(--text-muted)' }}>排序</span>
                      <GlassSelect
                        value={bgmSortBy}
                        options={BGM_CANDIDATE_SORT_OPTIONS}
                        onChange={setBgmSortBy}
                        tip="切换本季新番 / 搜索结果排序"
                        minWidth={92}
                      />
                    </div>
                  </div>
                  {bgmLoading ? (
                    <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                      正在加载…
                    </div>
                  ) : visibleBgmResults.length === 0 ? (
                    <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {bgmMode === 'search' ? '未找到匹配番剧' : '该日暂无新番'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {visibleBgmResults.map((c) => {
                        const subscribed = subscribedSubjectIds.has(c.subjectId)
                        return (
                          <div
                            key={c.subjectId}
                            className="glass-card p-2.5 flex items-center gap-3"
                          >
                            <AnimePoster id="frieren" posterUrl={c.posterUrl} width={42} height={56} />
                            <div className="min-w-0 flex-1 space-y-1">
                              {renderAnimeTitle(c.title, c.subjectId)}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                                <span className="truncate">
                                  {WEEKDAY_NAMES[c.weekday] ?? '周五'}
                                  {c.airTime ? ` ${c.airTime}` : ''} · 共 {c.totalEp} 集
                                </span>
                                {renderScoreBadges(c.score, c.rank)}
                              </div>
                              <button
                                type="button"
                                disabled={subscribed}
                                onClick={() => void window.reminnote.subscribeAnime(c)}
                                className="px-2.5 py-0.5 rounded-[6px] text-xs font-semibold cursor-pointer disabled:opacity-60"
                                style={{
                                  background: subscribed ? 'var(--ctrl-bg)' : 'var(--accent-anime-soft)',
                                  color: subscribed ? 'var(--text-muted)' : 'var(--accent-anime-text)'
                                }}
                              >
                                {subscribed ? '已订阅' : '+ 订阅'}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* 我的追番列表（5 分类标签 + 本地筛选 + 分页展开） */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([
                      ['airing', `连载追更 (${airingAnime.length})`],
                      ['backlog', `老番补番 (${backlogAnime.length})`],
                      ['wish', `想看 (${wishAnime.length})`],
                      ['on_hold', `搁置 (${onHoldAnime.length})`],
                      ['completed', `看过 (${completedAnime.length})`]
                    ] as const).map(([id, label]) => {
                      const active = effectiveAnimeTab === id
                      const activeColor =
                        id === 'airing'
                          ? 'var(--accent-anime)'
                          : id === 'backlog' || id === 'completed'
                            ? 'var(--accent-spark)'
                            : 'var(--accent-task)'
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setSelectedAnimeTab(id)
                            setAnimeLimit(ANIME_PAGE_SIZE)
                          }}
                          className="px-2.5 py-1 rounded-[8px] font-semibold tabular cursor-pointer"
                          style={{
                            background: active ? activeColor : 'var(--ctrl-bg)',
                            color: active ? '#fff' : 'var(--text-main)'
                          }}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 本地筛选与排序 */}
                {activeTabList.length > 0 || localAnimeFilter ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={localAnimeFilter}
                      onChange={(e) => {
                        setLocalAnimeFilter(e.target.value)
                        setAnimeLimit(ANIME_PAGE_SIZE)
                      }}
                      placeholder="筛选当前分类的番名…"
                      className="flex-1 min-w-[160px] max-w-[280px] px-2.5 py-1 rounded-[8px] border text-xs"
                      style={{
                        background: 'var(--ctrl-bg)',
                        borderColor: 'var(--card-border)',
                        color: 'var(--text-main)'
                      }}
                    />
                    {localAnimeFilter && (
                      <button
                        type="button"
                        onClick={() => setLocalAnimeFilter('')}
                        className="ctrl-btn px-2 py-1 text-xs"
                      >
                        清除
                      </button>
                    )}
                    <div className="ml-auto flex items-center gap-1.5 text-xs">
                      <span style={{ color: 'var(--text-muted)' }}>排序</span>
                      <GlassSelect
                        value={animeSortBy}
                        options={ANIME_SORT_OPTIONS}
                        onChange={(next) => {
                          setAnimeSortBy(next)
                          setAnimeLimit(ANIME_PAGE_SIZE)
                        }}
                        tip="切换追番列表排序方式"
                        minWidth={92}
                      />
                    </div>
                  </div>
                ) : null}

                {visibleAnime.length > 0 ? (
                  <div
                    className={
                      effectiveAnimeTab === 'completed'
                        ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5'
                        : 'grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3'
                    }
                  >
                    {visibleAnime.map(renderAnimeCard)}
                  </div>
                ) : (
                  <div className="glass-card p-4 text-xs flex flex-wrap items-center justify-between gap-2" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      {localAnimeFilter
                        ? '未找到匹配的番剧'
                        : effectiveAnimeTab === 'airing'
                          ? '暂无连载新番'
                          : '当前分类暂无番剧'}
                    </span>
                    {!localAnimeFilter && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleLoadCalendar()}
                          className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
                        >
                          本季新番
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPage('settings')
                            setSettingsSection('bangumi')
                          }}
                          className="px-2.5 py-1 rounded-[6px] text-xs font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-anime-soft)', color: 'var(--accent-anime-text)' }}
                        >
                          绑定 Bangumi
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {hiddenAnimeCount > 0 && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setAnimeLimit((n) => n + ANIME_PAGE_SIZE)}
                      className="ctrl-btn px-4 py-1.5 text-xs font-semibold tabular"
                    >
                      展开其余 {hiddenAnimeCount} 部
                    </button>
                  </div>
                )}
              </section>
            </div>
  )
}
