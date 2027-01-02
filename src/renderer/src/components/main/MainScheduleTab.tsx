import {
  BellRing,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ImagePlus,
  Tv,
  X
} from 'lucide-react'
import {
  formatFullWorkDateLabel,
  formatMonthHeader,
  formatShortWorkDate,
  shiftWorkDate,
  shiftYearMonth
} from '@shared/date'
import { WEEK_STRIP_NAMES } from './constants'
import { TaskRow } from './TaskRow'
import type { MainScheduleTabProps } from './tabProps'

export function MainScheduleTab(props: MainScheduleTabProps): React.JSX.Element {
  const {
    state, setPage, selectedDate, setSelectedDate, calendarOpen, setCalendarOpen,
    calendarMonth, setCalendarMonth, calendarRef, taskInput, setTaskInput,
    taskUrgent, setTaskUrgent, taskDraftImage, setTaskDraftImage, setPreviewImageUrl,
    showRepeatJumpDates, setShowRepeatJumpDates, todayAiringAnime, handleLoadCalendar,
    isViewingToday, isViewingPast, monthCalendarDates, monthOneOffDates, parsedTaskInput,
    weekDates, quickJumpDates, repeatOnlyJumpDates, activeDayTasks, dayTimeline,
    dayAnytime, activeDayOpenCount, activeDayDoneCount, submitTaskInput,
    handleTaskPaste, handleTaskAttachImage
  } = props

  return (
            <div className="space-y-4 w-full max-w-[1320px] mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-[16px] font-semibold">日程</h1>
                    {!isViewingToday && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                        style={{ background: 'var(--ctrl-bg)', color: 'var(--text-sub)' }}
                      >
                        {isViewingPast ? '过去' : '未来'}
                      </span>
                    )}
                  </div>
                </div>

                {/* 紧凑日期切换器 */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, -7))}
                    className="ctrl-btn w-6 h-7 flex items-center justify-center"
                    data-tip="上一周"
                    aria-label="上一周"
                  >
                    <ChevronsLeft size={13} strokeWidth={1.75} />
                  </button>
                  <div ref={calendarRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (!calendarOpen) setCalendarMonth(selectedDate.slice(0, 7))
                        setCalendarOpen((prev) => !prev)
                      }}
                      className="h-7 px-2.5 rounded-[7px] border text-xs tabular flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={{
                        background: calendarOpen ? 'var(--ctrl-hover)' : 'var(--ctrl-bg)',
                        borderColor: calendarOpen ? 'var(--accent-task)' : 'var(--card-border)',
                        color: 'var(--text-main)'
                      }}
                      data-tip="选择任意日期查看过去或未来计划"
                    >
                      <span>{selectedDate.replace(/-/g, '/')}</span>
                      <CalendarDays size={12} strokeWidth={1.75} className="opacity-75" />
                    </button>

                    {calendarOpen && (
                      <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[252px] rounded-[12px] p-2.5 glass-popover">
                        <div className="flex items-center justify-between gap-1 mb-2">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -12))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="上一年"
                              aria-label="上一年"
                            >
                              <ChevronsLeft size={12} strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -1))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="上一月"
                              aria-label="上一月"
                            >
                              <ChevronLeft size={12} strokeWidth={1.75} />
                            </button>
                          </div>
                          <span className="text-xs font-semibold tabular" style={{ color: 'var(--text-main)' }}>
                            {formatMonthHeader(`${calendarMonth}-01`)}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 1))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="下一月"
                              aria-label="下一月"
                            >
                              <ChevronRight size={12} strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 12))}
                              className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                              data-tip="下一年"
                              aria-label="下一年"
                            >
                              <ChevronsRight size={12} strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-7 gap-0.5 mb-1">
                          {WEEK_STRIP_NAMES.map((name) => (
                            <div
                              key={name}
                              className="h-5 flex items-center justify-center text-[10px] font-semibold"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {name}
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-7 gap-0.5">
                          {monthCalendarDates.map((d) => {
                            const inMonth = d.startsWith(calendarMonth)
                            const isSelected = d === selectedDate
                            const isToday = d === state.todayWorkDate
                            const summary = state.taskDateCounts[d]
                            const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                            const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                            const hasDone = (summary?.done ?? 0) > 0
                            const dayNum = Number(d.slice(8, 10))
                            return (
                              <button
                                key={d}
                                type="button"
                                onClick={() => {
                                  setSelectedDate(d)
                                  setCalendarOpen(false)
                                }}
                                className={`relative h-8 rounded-[7px] flex items-center justify-center text-[11px] tabular cursor-pointer ${
                                  isSelected ? '' : 'calendar-day-btn'
                                }`}
                                style={{
                                  background: isSelected
                                    ? 'var(--accent-task)'
                                    : isToday
                                      ? 'var(--accent-task-soft)'
                                      : 'transparent',
                                  border: isToday && !isSelected
                                    ? '1px solid var(--accent-task)'
                                    : '1px solid transparent',
                                  color: isSelected
                                    ? '#FFFFFF'
                                    : isToday
                                      ? 'var(--accent-task-text)'
                                      : 'var(--text-main)',
                                  fontWeight: isSelected || isToday ? 600 : 400,
                                  opacity: inMonth || isSelected || isToday ? 1 : 0.36
                                }}
                                data-tip={
                                  summary
                                    ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                                    : d
                                }
                              >
                                <span>{dayNum}</span>
                                {hasOneOffOpen ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected ? '#FFFFFF' : 'var(--accent-task)'
                                    }}
                                  />
                                ) : hasRepeatOnlyOpen ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected
                                        ? 'rgba(255, 255, 255, 0.5)'
                                        : 'var(--text-muted)',
                                      opacity: isSelected ? 1 : 0.45
                                    }}
                                  />
                                ) : hasDone ? (
                                  <span
                                    className="w-1 h-1 rounded-full absolute bottom-1"
                                    style={{
                                      background: isSelected
                                        ? 'rgba(255, 255, 255, 0.72)'
                                        : 'var(--status-success)'
                                    }}
                                  />
                                ) : null}
                              </button>
                            )
                          })}
                        </div>

                        <div
                          className="pt-2 mt-1.5 border-t flex items-center justify-between text-[11px]"
                          style={{ borderColor: 'var(--card-border)' }}
                        >
                          <div className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: 'var(--accent-task)' }}
                              />
                              专项
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full opacity-45"
                                style={{ background: 'var(--text-muted)' }}
                              />
                              日常
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: 'var(--status-success)' }}
                              />
                              完成
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDate(state.todayWorkDate)
                              setCalendarOpen(false)
                            }}
                            className="px-2 py-0.5 rounded-[5px] font-semibold cursor-pointer"
                            style={{
                              background: 'var(--accent-task-soft)',
                              color: 'var(--accent-task-text)'
                            }}
                          >
                            回到今天
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, 7))}
                    className="ctrl-btn w-6 h-7 flex items-center justify-center"
                    data-tip="下一周"
                    aria-label="下一周"
                  >
                    <ChevronsRight size={13} strokeWidth={1.75} />
                  </button>
                  {!isViewingToday && (
                    <button
                      type="button"
                      onClick={() => setSelectedDate(state.todayWorkDate)}
                      className="h-7 px-2 rounded-[7px] text-xs font-semibold cursor-pointer"
                      style={{
                        background: 'var(--accent-task-soft)',
                        color: 'var(--accent-task-text)'
                      }}
                    >
                      今天
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_312px] gap-4 xl:gap-5 items-start">
                <div className="space-y-4 min-w-0">

              {/* 紧凑单行周视图条 */}
              <div className="glass-card px-2 py-1.5 space-y-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, -1))}
                    className="ctrl-btn w-5 h-7 flex items-center justify-center shrink-0"
                    data-tip="前一天"
                    aria-label="前一天"
                  >
                    <ChevronLeft size={12} strokeWidth={1.75} />
                  </button>
                  <div className="grid grid-cols-7 gap-1 flex-1">
                    {weekDates.map((d, idx) => {
                      const isSelected = d === selectedDate
                      const isToday = d === state.todayWorkDate
                      const summary = state.taskDateCounts[d]
                      const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                      const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                      const hasDone = (summary?.done ?? 0) > 0
                      const monthNum = Number(d.slice(5, 7))
                      const dayNum = Number(d.slice(8, 10))
                      const dayText = dayNum === 1 ? `${monthNum}/1` : String(dayNum)
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className="h-7 px-1 rounded-[6px] flex items-center justify-center gap-1 cursor-pointer transition-colors border tabular"
                          style={{
                            background: isSelected
                              ? 'var(--accent-task)'
                              : isToday
                                ? 'var(--accent-task-soft)'
                                : 'transparent',
                            borderColor: isSelected
                              ? 'transparent'
                              : isToday
                                ? 'var(--accent-task)'
                                : 'transparent',
                            color: isSelected
                              ? '#FFFFFF'
                              : isToday
                                ? 'var(--accent-task-text)'
                                : 'var(--text-main)'
                          }}
                          data-tip={
                            summary
                              ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                              : d
                          }
                        >
                          <span
                            className="text-[11px] leading-none"
                            style={{ opacity: isSelected ? 0.88 : 0.65 }}
                          >
                            {WEEK_STRIP_NAMES[idx]}
                          </span>
                          <span className="text-[12px] font-semibold leading-none">{dayText}</span>
                          {hasOneOffOpen ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected ? '#FFFFFF' : 'var(--accent-task)'
                              }}
                            />
                          ) : hasRepeatOnlyOpen ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected
                                  ? 'rgba(255, 255, 255, 0.5)'
                                  : 'var(--text-muted)',
                                opacity: isSelected ? 1 : 0.45
                              }}
                            />
                          ) : hasDone ? (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                background: isSelected
                                  ? 'rgba(255, 255, 255, 0.72)'
                                  : 'var(--status-success)'
                              }}
                            />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftWorkDate(selectedDate, 1))}
                    className="ctrl-btn w-5 h-7 flex items-center justify-center shrink-0"
                    data-tip="后一天"
                    aria-label="后一天"
                  >
                    <ChevronRight size={12} strokeWidth={1.75} />
                  </button>
                </div>

                {/* 其他有待办日期的快捷跳转胶囊（专项直显，纯日常重复可折叠） */}
                {(quickJumpDates.length > 0 || repeatOnlyJumpDates.length > 0) && (
                  <div
                    className="flex flex-wrap items-center gap-1 pt-1 border-t text-[11px] tabular"
                    style={{ borderColor: 'var(--card-border)' }}
                  >
                    <span className="px-0.5" style={{ color: 'var(--text-muted)' }}>
                      其他待办：
                    </span>
                    {quickJumpDates.map(([date, summary]) => {
                      const year = date.slice(0, 4)
                      const month = Number(date.slice(5, 7))
                      const day = Number(date.slice(8, 10))
                      const label =
                        year === state.todayWorkDate.slice(0, 4)
                          ? `${month}月${day}日`
                          : `${year}年${month}月${day}日`
                      return (
                        <button
                          key={date}
                          type="button"
                          onClick={() => setSelectedDate(date)}
                          className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-semibold"
                          style={{ color: 'var(--text-sub)' }}
                          data-tip={`${date}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open}）`}
                        >
                          {label} · {summary.oneOffOpen}
                        </button>
                      )
                    })}
                    {repeatOnlyJumpDates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowRepeatJumpDates((v) => !v)}
                        className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-semibold inline-flex items-center gap-0.5"
                        style={{ color: 'var(--text-muted)' }}
                        data-tip="展开或折叠仅含日常重复任务的日期"
                      >
                        日常 +{repeatOnlyJumpDates.length}天
                        {showRepeatJumpDates ? (
                          <ChevronDown size={11} strokeWidth={2} />
                        ) : (
                          <ChevronRight size={11} strokeWidth={2} />
                        )}
                      </button>
                    )}
                    {showRepeatJumpDates &&
                      repeatOnlyJumpDates.map(([date, summary]) => {
                        const year = date.slice(0, 4)
                        const month = Number(date.slice(5, 7))
                        const day = Number(date.slice(8, 10))
                        const label =
                          year === state.todayWorkDate.slice(0, 4)
                            ? `${month}月${day}日`
                            : `${year}年${month}月${day}日`
                        return (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setSelectedDate(date)}
                            className="ctrl-btn px-1.5 py-0.5 rounded-[5px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                            data-tip={`${date}（日常重复 ${summary.open}）`}
                          >
                            {label} · {summary.open}
                          </button>
                        )
                      })}
                  </div>
                )}
              </div>

              {/* 今日新番快捷条（追番主线首屏露出） */}
              <div className="glass-card bar-left bar-anime px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPage('anime')}
                    className="inline-flex items-center gap-1.5 font-semibold shrink-0 cursor-pointer"
                    style={{ color: 'var(--accent-anime-text)' }}
                  >
                    <Tv size={13} strokeWidth={2} />
                    <span>{todayAiringAnime.length > 0 ? `今日新番 ${todayAiringAnime.length}` : '追番雷达'}</span>
                  </button>
                  {todayAiringAnime.length > 0 ? (
                    todayAiringAnime.slice(0, 3).map(({ item, slot }) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPage('anime')}
                        className="ctrl-btn px-2 py-0.5 rounded-[6px] inline-flex items-center gap-1.5 max-w-[220px]"
                      >
                        <span className="tabular font-semibold" style={{ color: 'var(--accent-anime-text)' }}>
                          {slot.readyTime}
                        </span>
                        <span className="truncate">{item.title}</span>
                      </button>
                    ))
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>今日无连载更新</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {todayAiringAnime.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPage('anime')
                        void handleLoadCalendar()
                      }}
                      className="ctrl-btn px-2 py-0.5 rounded-[6px] font-semibold"
                    >
                      本季新番
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPage('anime')}
                    className="ctrl-btn px-2 py-0.5 rounded-[6px] font-semibold"
                    style={{ color: 'var(--accent-anime-text)' }}
                  >
                    全部 →
                  </button>
                </div>
              </div>

              {/* 自然语言快速录入 */}
              <div
                className={`glass-card bar-left ${
                  taskUrgent || parsedTaskInput.urgent ? 'bar-urgent' : 'bar-task'
                } p-3 pl-4 space-y-2`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={taskInput}
                    onPaste={handleTaskPaste}
                    onChange={(e) => setTaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitTaskInput()
                    }}
                    placeholder="明天 14:00 开会"
                    className="flex-1 bg-transparent text-[13px]"
                    style={{ color: 'var(--text-main)' }}
                  />
                  <button
                    type="button"
                    onClick={handleTaskAttachImage}
                    className="ctrl-btn w-7 h-7 flex items-center justify-center shrink-0"
                    data-tip="粘贴剪贴板图片，无图时选择本地图片"
                    aria-label="添加计划图片"
                  >
                    <ImagePlus size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskUrgent((prev) => !prev)}
                    className="px-2.5 py-1 rounded-[8px] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                    style={{
                      background:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent-soft)'
                          : 'var(--ctrl-bg)',
                      color:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent-text)'
                          : 'var(--text-sub)',
                      border:
                        taskUrgent || parsedTaskInput.urgent
                          ? '1px solid var(--accent-urgent)'
                          : '1px solid transparent'
                    }}
                    data-tip="紧急提醒：无论免打扰、全屏或静音均强制弹出"
                  >
                    <BellRing size={12} strokeWidth={2} />
                    紧急
                  </button>
                  <button
                    type="button"
                    onClick={submitTaskInput}
                    className="px-3 py-1 rounded-[8px] text-xs font-semibold text-white cursor-pointer shrink-0"
                    style={{
                      background:
                        taskUrgent || parsedTaskInput.urgent
                          ? 'var(--accent-urgent)'
                          : 'var(--accent-task)'
                    }}
                  >
                    添加计划
                  </button>
                </div>
                {(taskInput.trim() || taskDraftImage) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular">
                    {(taskUrgent || parsedTaskInput.urgent) && (
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold"
                        style={{
                          background: 'var(--accent-urgent-soft)',
                          color: 'var(--accent-urgent-text)'
                        }}
                      >
                        紧急
                      </span>
                    )}
                    <span
                      className="px-2 py-0.5 rounded-full font-semibold"
                      style={{ background: 'var(--accent-task-soft)', color: 'var(--accent-task-text)' }}
                    >
                      {parsedTaskInput.suggestedMode === 'task'
                        ? parsedTaskInput.previewLabel
                        : isViewingToday
                          ? '今日全天'
                          : `${formatShortWorkDate(selectedDate, state.todayWorkDate)}全天`}
                    </span>
                    <span style={{ color: 'var(--text-sub)' }}>
                      标题：{taskInput.trim() ? parsedTaskInput.title : '（图片计划）'}
                    </span>
                  </div>
                )}
                {taskDraftImage && (
                  <div className="flex items-center gap-2.5 pt-0.5">
                    <div className="relative inline-block">
                      <img
                        src={taskDraftImage.url}
                        alt="待添加计划图片"
                        onClick={() => setPreviewImageUrl(taskDraftImage.url)}
                        className="h-14 max-w-[180px] rounded-[8px] object-cover border cursor-zoom-in"
                        style={{ borderColor: 'var(--card-border)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setTaskDraftImage(null)}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white cursor-pointer"
                        data-tip="移除图片"
                        aria-label="移除图片"
                      >
                        <X size={11} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 昨日未完（仅在浏览今天时提示，防止遗漏） */}
              {isViewingToday && state.overdueTasks.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px] font-semibold">
                      昨日未完（{state.overdueTasks.length}）
                    </h2>
                    <button
                      type="button"
                      onClick={() => void window.reminnote.deferAllOverdueToToday()}
                      className="ctrl-btn px-2.5 py-1 text-xs font-semibold"
                    >
                      一键顺延到今天
                    </button>
                  </div>
                  <div className="space-y-2">
                    {state.overdueTasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        todayWorkDate={state.todayWorkDate}
                        boundaryHour={state.dayBoundaryHour}
                        showDate
                        onDefer={() => void window.reminnote.deferTaskToToday(t.id)}
                        onPreviewImage={setPreviewImageUrl}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 当前选中日期的计划 */}
              {!isViewingToday && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <h2 className="text-[13px] font-semibold tabular">
                    {formatFullWorkDateLabel(selectedDate, state.todayWorkDate)} ·{' '}
                    {isViewingPast ? '过去计划' : '未来计划'}
                  </h2>
                  {activeDayTasks.length > 0 && (
                    <span className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                      待办 {activeDayOpenCount} · 已完成 {activeDayDoneCount}
                    </span>
                  )}
                </div>
              )}

              {!isViewingToday && activeDayTasks.length === 0 ? (
                <div className="glass-card p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                  暂无计划
                </div>
              ) : (
                <>
                  {/* 时间轴 */}
                  <section className="space-y-2">
                    <h2 className="text-[13px] font-semibold">
                      {isViewingToday ? '今日时间轴' : '时间轴'}
                    </h2>
                    {dayTimeline.length === 0 ? (
                      <div className="glass-card p-3.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        暂无定时计划
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {dayTimeline.map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            todayWorkDate={state.todayWorkDate}
                            boundaryHour={state.dayBoundaryHour}
                            onDefer={
                              isViewingPast && t.status === 'open'
                                ? () => void window.reminnote.deferTaskToToday(t.id)
                                : undefined
                            }
                            onPreviewImage={setPreviewImageUrl}
                          />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 全天计划 */}
                  {dayAnytime.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[13px] font-semibold">
                        {isViewingToday ? '今日全天' : '全天计划'}
                      </h2>
                      <div className="space-y-2">
                        {dayAnytime.map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            todayWorkDate={state.todayWorkDate}
                            boundaryHour={state.dayBoundaryHour}
                            onDefer={
                              isViewingPast && t.status === 'open'
                                ? () => void window.reminnote.deferTaskToToday(t.id)
                                : undefined
                            }
                            onPreviewImage={setPreviewImageUrl}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
                </div>

                {/* 宽屏右侧常驻月历与本月专项 */}
                <aside className="hidden xl:block sticky top-0 space-y-3">
                  <div className="glass-card p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -12))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="上一年"
                        >
                          <ChevronsLeft size={12} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, -1))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="上一月"
                        >
                          <ChevronLeft size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                      <span className="text-[13px] font-semibold tabular" style={{ color: 'var(--text-main)' }}>
                        {formatMonthHeader(`${calendarMonth}-01`)}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 1))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="下一月"
                        >
                          <ChevronRight size={12} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalendarMonth((m) => shiftYearMonth(m, 12))}
                          className="ctrl-btn w-6 h-6 flex items-center justify-center rounded-[6px]"
                          aria-label="下一年"
                        >
                          <ChevronsRight size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-0.5">
                      {WEEK_STRIP_NAMES.map((name) => (
                        <div
                          key={name}
                          className="h-5 flex items-center justify-center text-[10px] font-semibold"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {name}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {monthCalendarDates.map((d) => {
                        const inMonth = d.startsWith(calendarMonth)
                        const isSelected = d === selectedDate
                        const isToday = d === state.todayWorkDate
                        const summary = state.taskDateCounts[d]
                        const hasOneOffOpen = (summary?.oneOffOpen ?? 0) > 0
                        const hasRepeatOnlyOpen = (summary?.open ?? 0) > 0 && !hasOneOffOpen
                        const hasDone = (summary?.done ?? 0) > 0
                        const dayNum = Number(d.slice(8, 10))
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setSelectedDate(d)}
                            className={`relative h-9 rounded-[8px] flex items-center justify-center text-[12px] tabular cursor-pointer ${
                              isSelected ? '' : 'calendar-day-btn'
                            }`}
                            style={{
                              background: isSelected
                                ? 'var(--accent-task)'
                                : isToday
                                  ? 'var(--accent-task-soft)'
                                  : 'transparent',
                              border: isToday && !isSelected
                                ? '1px solid var(--accent-task)'
                                : '1px solid transparent',
                              color: isSelected
                                ? '#FFFFFF'
                                : isToday
                                  ? 'var(--accent-task-text)'
                                  : 'var(--text-main)',
                              fontWeight: isSelected || isToday ? 600 : 400,
                              opacity: inMonth || isSelected || isToday ? 1 : 0.34
                            }}
                            data-tip={
                              summary
                                ? `${d}（专项 ${summary.oneOffOpen} · 总待办 ${summary.open} · 完成 ${summary.done}）`
                                : d
                            }
                          >
                            <span>{dayNum}</span>
                            {hasOneOffOpen ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{ background: isSelected ? '#FFFFFF' : 'var(--accent-task)' }}
                              />
                            ) : hasRepeatOnlyOpen ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{
                                  background: isSelected ? 'rgba(255, 255, 255, 0.5)' : 'var(--text-muted)',
                                  opacity: isSelected ? 1 : 0.45
                                }}
                              />
                            ) : hasDone ? (
                              <span
                                className="w-1 h-1 rounded-full absolute bottom-1"
                                style={{
                                  background: isSelected ? 'rgba(255, 255, 255, 0.72)' : 'var(--status-success)'
                                }}
                              />
                            ) : null}
                          </button>
                        )
                      })}
                    </div>

                    <div
                      className="pt-2 border-t flex items-center justify-between text-[11px]"
                      style={{ borderColor: 'var(--card-border)' }}
                    >
                      <div className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent-task)' }} />
                          专项
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full opacity-45" style={{ background: 'var(--text-muted)' }} />
                          日常
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--status-success)' }} />
                          完成
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedDate(state.todayWorkDate)}
                        className="px-2 py-0.5 rounded-[5px] font-semibold cursor-pointer"
                        style={{
                          background: 'var(--accent-task-soft)',
                          color: 'var(--accent-task-text)'
                        }}
                      >
                        今天
                      </button>
                    </div>
                  </div>

                  {monthOneOffDates.length > 0 && (
                    <div className="glass-card p-3 space-y-2">
                      <div className="text-[12px] font-semibold" style={{ color: 'var(--text-sub)' }}>
                        本月专项
                      </div>
                      <div className="space-y-1">
                        {monthOneOffDates.map(([date, summary]) => {
                          const month = Number(date.slice(5, 7))
                          const day = Number(date.slice(8, 10))
                          const active = date === selectedDate
                          return (
                            <button
                              key={date}
                              type="button"
                              onClick={() => setSelectedDate(date)}
                              className="w-full px-2.5 py-1.5 rounded-[8px] flex items-center justify-between text-xs tabular cursor-pointer transition-colors"
                              style={{
                                background: active ? 'var(--accent-task-soft)' : 'var(--ctrl-bg)',
                                color: active ? 'var(--accent-task-text)' : 'var(--text-main)'
                              }}
                            >
                              <span className="font-semibold">
                                {month}月{day}日
                              </span>
                              <span style={{ color: active ? 'var(--accent-task-text)' : 'var(--text-sub)' }}>
                                {summary.oneOffOpen} 项
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </aside>
              </div>
            </div>
  )
}
