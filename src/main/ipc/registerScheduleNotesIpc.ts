import { basename } from 'node:path'
import { ipcMain } from 'electron'
import { formatShortWorkDate, getWorkDate } from '../../shared/date'
import { parseCaptureInput } from '../../shared/nlp'
import type { AllDayReminderInterval, UpdateTaskInput } from '../../shared/types'
import { exportNoteToMarkdown } from '../storage'
import type { MainIpcContext } from './types'

export function registerScheduleNotesIpc(ctx: MainIpcContext): void {
  const { state } = ctx

  ipcMain.handle(
    'allday:set-config',
    (
      _e,
      payload: { intervalHours?: AllDayReminderInterval; evePreviewEnabled?: boolean }
    ) => {
      const db = ctx.getDb()
      if (
        payload.intervalHours === 0 ||
        payload.intervalHours === 2 ||
        payload.intervalHours === 3 ||
        payload.intervalHours === 4
      ) {
        state.allDayReminderIntervalHours = payload.intervalHours
        db?.setSetting('allDayReminderIntervalHours', String(payload.intervalHours))
      }
      if (typeof payload.evePreviewEnabled === 'boolean') {
        state.allDayEvePreviewEnabled = payload.evePreviewEnabled
        db?.setSetting('allDayEvePreviewEnabled', payload.evePreviewEnabled ? '1' : '0')
      }
      ctx.showToast(
        state.allDayReminderIntervalHours > 0
          ? `全天计划提醒：每 ${state.allDayReminderIntervalHours} 小时复提醒`
          : '已关闭普通全天计划周期提醒（紧急全天仍每 3 小时兜底）'
      )
      ctx.broadcast()
    }
  )

  ipcMain.handle('alert:trigger', (_e, kind: 'anime' | 'task', delaySec?: number) =>
    ctx.scheduleAlert(kind, delaySec ?? 0)
  )

  ipcMain.handle(
    'alert:resolve',
    (_e, id: string, action: 'primary' | 'snooze' | 'dismiss' | 'mute-today', snoozeMin = 15) => {
      const db = ctx.getDb()
      const idx = state.alerts.findIndex((a) => a.id === id)
      if (idx === -1) return
      const [item] = state.alerts.splice(idx, 1)
      if (state.petSpeech?.kind === 'alert' && state.petSpeech.alertId === item.id) {
        ctx.hidePetSpeechImmediate()
        state.petPose = ctx.computeRestingPetPose()
        ctx.syncPetTimers()
      }

      if (action === 'dismiss') {
        ctx.cleanupAfterAlertResolved()
        ctx.broadcast()
        return
      }
      if (action === 'mute-today') {
        ctx.muteAllDayAlertToday(item)
        ctx.cleanupAfterAlertResolved()
        ctx.broadcast()
        return
      }
      if (action === 'primary' && item.isSummary) {
        ctx.openMain('schedule')
        ctx.cleanupAfterAlertResolved()
        ctx.broadcast()
        return
      }
      if (action === 'primary' && item.kind === 'quota') {
        ctx.openMain('settings')
        ctx.cleanupAfterAlertResolved()
        ctx.broadcast()
        return
      }
      if (action === 'primary' && item.kind === 'anime') {
        const bgmSubjectId = item.animeId && db ? db.getAnimeById(item.animeId)?.bgmSubjectId : null
        void ctx.openKazumi(item.title, bgmSubjectId)
      } else if (action === 'primary' && item.taskId && db) {
        const res = db.toggleTask(item.taskId)
        ctx.syncStateFromDb()
        if (res?.task.status === 'done') {
          ctx.showToast(
            res.spawnedTask
              ? `已完成「${res.task.title}」，已生成下期任务`
              : `已完成「${res.task.title}」`,
            {
              kind: 'uncomplete-task',
              id: res.task.id,
              spawnedTaskId: res.spawnedTask?.id ?? null
            }
          )
        }
      } else if (action === 'primary') {
        ctx.showToast(`已完成「${item.title}」`)
      } else {
        const minutes = Math.max(1, Math.min(240, Math.round(snoozeMin)))
        if (item.animeId && db) {
          db.snoozeReminder('anime', item.animeId, Date.now() + minutes * 60_000)
        } else if (item.taskId && db) {
          db.snoozeReminder('task', item.taskId, Date.now() + minutes * 60_000)
        }
        ctx.showToast(
          minutes >= 60 ? `已推迟 ${Math.round(minutes / 60)} 小时后再提醒` : `已推迟 ${minutes} 分钟后再提醒`
        )
      }
      ctx.cleanupAfterAlertResolved()
      ctx.broadcast()
    }
  )

  ipcMain.handle('alert:clear', () => {
    state.alerts = []
    state.deferredAlerts = []
    ctx.cleanupAfterAlertResolved()
    ctx.showToast('已恢复静息半藏气泡')
  })

  ipcMain.handle('task:list-by-date', (_e, workDate: string) => {
    const db = ctx.getDb()
    if (!db || typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return []
    return db.listTasksForDate(workDate)
  })

  ipcMain.handle(
    'task:create-text',
    (
      _e,
      text: string,
      defaultWorkDate?: string,
      urgent?: boolean,
      imagePath?: string | null
    ) => {
      const db = ctx.getDb()
      if (!db) return
      const clean = text.trim()
      const rawImg = typeof imagePath === 'string' && imagePath.trim() ? imagePath.trim() : null
      const imgFile =
        rawImg && /^[a-zA-Z0-9._-]{1,128}$/.test(rawImg) && !rawImg.includes('..') ? rawImg : null
      if (!clean && !imgFile) return
      const safeDefault =
        typeof defaultWorkDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(defaultWorkDate)
          ? defaultWorkDate
          : undefined
      const parsed = parseCaptureInput(clean, new Date(), state.dayBoundaryHour, safeDefault)
      const isUrgent = Boolean(urgent || parsed.urgent)
      const title = clean ? parsed.title : '（图片计划）'
      db.createTask({
        title,
        kind: parsed.kind,
        workDate: parsed.workDate,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        repeatRule: parsed.repeatRule,
        urgent: isUrgent,
        imagePath: imgFile
      })
      if (parsed.repeatRule !== 'none') {
        db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
      }
      ctx.syncStateFromDb()
      const suffix =
        parsed.workDate !== state.todayWorkDate
          ? `（${formatShortWorkDate(parsed.workDate, state.todayWorkDate)}）`
          : ''
      ctx.showToast(
        isUrgent
          ? `已添加紧急提醒：${title}${suffix}`
          : imgFile
            ? `已添加带图计划：${title}${suffix}`
            : `已添加：${title}${suffix}`
      )
    }
  )

  ipcMain.handle('task:update', (_e, input: UpdateTaskInput) => {
    const db = ctx.getDb()
    if (!db || !input || typeof input.id !== 'string') return null
    const existing = db.getTaskById(input.id)
    if (!existing) return null
    if (typeof input.workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.workDate)) {
      ctx.showToast('日期格式无效')
      return null
    }
    const imgFile =
      typeof input.imagePath === 'string' && input.imagePath.trim()
        ? basename(input.imagePath.trim())
        : null
    const cleanTitle = typeof input.title === 'string' ? input.title.trim() : ''
    if (!cleanTitle && !imgFile) {
      ctx.showToast('标题和图片不能同时为空')
      return null
    }
    const kind =
      input.kind === 'time' || input.kind === 'range' || input.kind === 'anytime'
        ? input.kind
        : 'anytime'
    const timeRegex = /^\d{2}:\d{2}$/
    const startTime =
      kind === 'anytime'
        ? null
        : typeof input.startTime === 'string' && timeRegex.test(input.startTime)
          ? input.startTime
          : existing.startTime ?? '09:00'
    const endTime =
      kind !== 'range'
        ? null
        : typeof input.endTime === 'string' && timeRegex.test(input.endTime)
          ? input.endTime
          : existing.endTime ?? startTime
    const repeatRule =
      input.repeatRule === 'daily' ||
      input.repeatRule === 'weekday' ||
      input.repeatRule === 'weekly' ||
      input.repeatRule === 'none'
        ? input.repeatRule
        : 'none'
    const normalizedTitle = cleanTitle || '（图片计划）'

    const scheduleChanged =
      existing.workDate !== input.workDate ||
      existing.kind !== kind ||
      existing.startTime !== startTime ||
      existing.endTime !== endTime

    const updated = db.updateTask({
      id: input.id,
      title: normalizedTitle,
      kind,
      workDate: input.workDate,
      startTime,
      endTime,
      repeatRule,
      urgent: Boolean(input.urgent),
      imagePath: imgFile
    })
    if (!updated) return null
    if (repeatRule !== 'none') {
      db.ensureRollingRepeatTasks(getWorkDate(new Date(), state.dayBoundaryHour))
    }
    if (scheduleChanged) {
      state.alerts = state.alerts.filter((a) => a.taskId !== input.id)
      state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== input.id)
      ctx.cleanupAfterAlertResolved()
    }
    ctx.syncStateFromDb()
    ctx.showToast('已更新计划')
    return updated
  })

  ipcMain.handle('task:toggle-urgent', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    const updated = db.toggleTaskUrgent(id)
    if (!updated) return
    ctx.syncStateFromDb()
    ctx.showToast(
      updated.urgent
        ? `已设为紧急提醒（穿透免打扰、全屏与静音）：${updated.title}`
        : `已取消紧急提醒：${updated.title}`
    )
  })

  ipcMain.handle('task:toggle', (_e, id: string) => {
    ctx.performToggleTask(id)
  })

  ipcMain.handle('task:delete', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    const existing = db.getTaskById(id)
    if (!existing) return
    if (db.softDeleteTask(id)) {
      state.alerts = state.alerts.filter((a) => a.taskId !== id)
      state.deferredAlerts = state.deferredAlerts.filter((a) => a.taskId !== id)
      ctx.cleanupAfterAlertResolved()
      ctx.syncStateFromDb()
      ctx.showToast(`已移除「${existing.title}」`, { kind: 'restore-task', id })
    }
  })

  ipcMain.handle('task:defer', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    const existing = db.getTaskById(id)
    if (!existing) return
    if (db.deferTaskToDate(id, state.todayWorkDate)) {
      ctx.syncStateFromDb()
      ctx.showToast('已顺延到今天', {
        kind: 'restore-overdue',
        entries: [{ id, prevWorkDate: existing.workDate }]
      })
    }
  })

  ipcMain.handle('task:defer-overdue', () => {
    const db = ctx.getDb()
    if (!db) return
    const { count, entries } = db.deferAllOverdueToDate(state.todayWorkDate)
    ctx.syncStateFromDb()
    if (count > 0) {
      ctx.showToast(`已将 ${count} 条昨日未完顺延到今天`, { kind: 'restore-overdue', entries })
    } else {
      ctx.showToast('没有待顺延事项')
    }
  })

  ipcMain.handle('note:promote', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    const note = db.getNoteById(id)
    if (!note) return
    const parsed = parseCaptureInput(note.content, new Date(), state.dayBoundaryHour)
    const task = db.createTask({
      title: parsed.title,
      kind: parsed.kind,
      workDate: parsed.workDate,
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      repeatRule: parsed.repeatRule,
      urgent: parsed.urgent,
      imagePath: note.imagePath,
      sourceNoteId: note.id
    })
    db.markNotePromoted(note.id, task.id)
    ctx.syncStateFromDb()
    ctx.showToast(`闪念已转为计划：${task.title}`, {
      kind: 'unpromote-note',
      noteId: note.id,
      taskId: task.id
    })
  })

  ipcMain.handle('note:archive', (_e, id: string) => {
    const db = ctx.getDb()
    const dataPaths = ctx.getDataPaths()
    if (!db || !dataPaths) return
    const note = db.getNoteById(id)
    if (!note) return
    const mdFileName = exportNoteToMarkdown(note, dataPaths)
    db.markNoteArchived(note.id, mdFileName)
    ctx.syncStateFromDb()
    ctx.showToast(`已归档 Markdown：${mdFileName}`)
  })

  ipcMain.handle('note:dismiss', (_e, id: string) => {
    const db = ctx.getDb()
    if (!db) return
    if (db.dismissNote(id)) {
      ctx.syncStateFromDb()
      ctx.showToast('已划掉这条闪念', { kind: 'restore-note', id })
    }
  })

  ipcMain.handle('toast:undo', () => {
    const db = ctx.getDb()
    const action = state.toast?.undoAction
    if (!db || !action) return
    if (action.kind === 'restore-task') {
      db.restoreTask(action.id)
    } else if (action.kind === 'restore-note') {
      db.restoreNote(action.id)
    } else if (action.kind === 'uncomplete-task') {
      db.uncompleteTask(action.id, action.spawnedTaskId)
    } else if (action.kind === 'restore-overdue') {
      db.restoreTaskWorkDates(action.entries)
    } else if (action.kind === 'unpromote-note') {
      db.unpromoteNote(action.noteId, action.taskId)
    } else if (action.kind === 'restore-anime') {
      db.restoreAnime(action.item)
    }
    const timer = ctx.getToastClearTimer()
    if (timer) clearTimeout(timer)
    state.toast = null
    ctx.syncStateFromDb()
    ctx.showToast('已撤销刚才的操作')
  })
}
