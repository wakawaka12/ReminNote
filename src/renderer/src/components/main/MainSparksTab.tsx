import {
  FileText,
  FolderOpen,
  ImagePlus,
  X
} from 'lucide-react'
import { formatRelativeSparkTime } from '@shared/date'
import { NoteCard } from './NoteCard'
import type { MainSparksTabProps } from './tabProps'

export function MainSparksTab(props: MainSparksTabProps): React.JSX.Element {
  const { state, sparkInput, setSparkInput, setPreviewImageUrl, submitSparkInput, handleSparkPaste } = props

  return (
            <div className="space-y-4 w-full max-w-[1320px] mx-auto">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-[16px] font-semibold">灵感箱</h1>
                <button
                  type="button"
                  onClick={() => void window.reminnote.openFolder('notes')}
                  className="ctrl-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <FolderOpen size={13} strokeWidth={1.75} />
                  打开 notes 目录
                </button>
              </div>

              {/* 快记输入框（支持贴图） */}
              <div className="glass-card bar-left bar-spark p-3 pl-4 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sparkInput}
                    onPaste={handleSparkPaste}
                    onChange={(e) => setSparkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitSparkInput()
                    }}
                    placeholder="记录想法、链接或贴图…"
                    className="flex-1 bg-transparent text-[13px]"
                    style={{ color: 'var(--text-main)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void window.reminnote.pasteCaptureImage()}
                    className="ctrl-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <ImagePlus size={13} strokeWidth={1.75} />
                    粘贴截图
                  </button>
                  <button
                    type="button"
                    onClick={submitSparkInput}
                    className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer shrink-0"
                    style={{ background: 'var(--accent-spark)' }}
                  >
                    保存闪念
                  </button>
                </div>
                {state.captureDraftImage && (
                  <div className="flex items-center gap-2.5">
                    <div className="relative inline-block">
                      <img
                        src={state.captureDraftImage.url}
                        alt="待保存截图"
                        className="h-14 max-w-[180px] rounded-[8px] object-cover border"
                        style={{ borderColor: 'var(--card-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => void window.reminnote.clearCaptureImage()}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white cursor-pointer"
                        data-tip="移除截图"
                        aria-label="移除截图"
                      >
                        <X size={11} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 拾光重温 */}
              {state.revisitNote && (
                <section className="space-y-2">
                  <h2 className="text-[13px] font-semibold">拾光重温</h2>
                  <div className="glass-card bar-left bar-spark p-4 pl-5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--accent-spark-text)' }}>
                        {formatRelativeSparkTime(state.revisitNote.createdAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void window.reminnote.promoteNoteToTask(state.revisitNote!.id)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                        >
                          转计划
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.reminnote.archiveNoteToMarkdown(state.revisitNote!.id)}
                          className="px-2.5 py-1 rounded-[7px] font-semibold cursor-pointer"
                          style={{ background: 'var(--accent-spark-soft)', color: 'var(--accent-spark-text)' }}
                        >
                          归档 MD
                        </button>
                      </div>
                    </div>
                    <div className="text-[14px] whitespace-pre-wrap break-words">
                      {state.revisitNote.content}
                    </div>
                  </div>
                </section>
              )}

              {/* 活跃闪念网格 */}
              <section className="space-y-2">
                <h2 className="text-[13px] font-semibold">全部闪念（{state.notes.length}）</h2>
                {state.notes.length === 0 ? (
                  <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                    暂无闪念
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                    {state.notes.map((n) => (
                      <NoteCard key={n.id} note={n} onPreviewImage={setPreviewImageUrl} />
                    ))}
                  </div>
                )}
              </section>

              {/* 已归档 Markdown 列表 */}
              {state.archivedNotes.length > 0 && (
                <section className="space-y-2 pt-1">
                  <h2 className="text-[13px] font-semibold">已归档 Markdown</h2>
                  <div className="space-y-1.5">
                    {state.archivedNotes.map((n) => (
                      <div
                        key={n.id}
                        className="glass-card px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText size={13} strokeWidth={1.75} style={{ color: 'var(--accent-spark-text)' }} />
                          <span className="truncate font-semibold">{n.archivedMdPath ?? n.content}</span>
                        </div>
                        <span className="tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {formatRelativeSparkTime(n.updatedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
  )
}
