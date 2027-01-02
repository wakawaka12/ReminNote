import { existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import dayjs from 'dayjs'
import type { BackupInfo } from '../shared/types'
import type { ReminNoteDb } from './db'

const BACKUP_NAME_RE = /^reminnote-\d{4}-\d{2}-\d{2}\.sqlite$/

function listBackupFilesDesc(backupsDir: string): string[] {
  if (!existsSync(backupsDir)) return []
  return readdirSync(backupsDir)
    .filter((name) => BACKUP_NAME_RE.test(name))
    .sort((a, b) => b.localeCompare(a))
}

export function getBackupInfo(backupsDir: string): BackupInfo {
  const files = listBackupFilesDesc(backupsDir)
  return {
    count: files.length,
    lastBackupFile: files[0] ?? null
  }
}

/**
 * 使用 SQLite VACUUM INTO 生成每日紧凑无锁备份快照，并自动轮转保留最近 maxKeep 份。
 */
export function runDailyBackup(
  db: ReminNoteDb,
  backupsDir: string,
  now: Date = new Date(),
  maxKeep = 14,
  force = false
): BackupInfo {
  mkdirSync(backupsDir, { recursive: true })
  const fileName = `reminnote-${dayjs(now).format('YYYY-MM-DD')}.sqlite`
  const targetPath = join(backupsDir, fileName)

  if (force || !existsSync(targetPath)) {
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
    try {
      const escaped = tmpPath.replace(/'/g, "''")
      db.db.exec(`VACUUM INTO '${escaped}'`)
      renameSync(tmpPath, targetPath)
    } catch (err) {
      if (existsSync(tmpPath)) {
        try {
          unlinkSync(tmpPath)
        } catch {
          // 忽略临时文件清理失败
        }
      }
      throw err
    }
  }

  const files = listBackupFilesDesc(backupsDir)
  for (const oldFile of files.slice(Math.max(1, maxKeep))) {
    try {
      unlinkSync(join(backupsDir, oldFile))
    } catch {
      // 忽略单份旧备份清理失败，不阻断主流程
    }
  }
  // 清理异常退出残留的 .tmp 备份临时文件
  for (const name of readdirSync(backupsDir)) {
    if (name.includes('.tmp')) {
      try {
        unlinkSync(join(backupsDir, name))
      } catch {
        // 忽略
      }
    }
  }

  return getBackupInfo(backupsDir)
}
