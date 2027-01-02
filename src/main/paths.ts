import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type DataPaths = {
  rootDir: string
  dbPath: string
  attachmentsDir: string
  postersDir: string
  notesDir: string
  notesAssetsDir: string
  backupsDir: string
  petsDir: string
  logsDir: string
}

function isDirWritable(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.write-probe-${process.pid}`)
    writeFileSync(probe, 'ok', 'utf8')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

/**
 * 解析并确保便携数据目录存在。
 * 优先级：显式参数 > REMINNOTE_DATA_DIR 环境变量 > 调用方传入的默认目录（若不可写则自动回退到 %LOCALAPPDATA%/ReminNote/data）。
 */
export function resolveDataPaths(baseDir?: string): DataPaths {
  const preferredDir = baseDir ?? process.env['REMINNOTE_DATA_DIR'] ?? join(process.cwd(), 'data')
  const fallbackDir = join(process.env['LOCALAPPDATA'] || homedir(), 'ReminNote', 'data')
  const rootDir = isDirWritable(preferredDir) ? preferredDir : fallbackDir
  const attachmentsDir = join(rootDir, 'attachments')
  const postersDir = join(rootDir, 'posters')
  const notesDir = join(rootDir, 'notes')
  const notesAssetsDir = join(notesDir, 'assets')
  const backupsDir = join(rootDir, 'backups')
  const petsDir = join(rootDir, 'pets')

  for (const dir of [rootDir, attachmentsDir, postersDir, notesDir, notesAssetsDir, backupsDir, petsDir]) {
    mkdirSync(dir, { recursive: true })
  }

  return {
    rootDir,
    dbPath: join(rootDir, 'reminnote.sqlite'),
    attachmentsDir,
    postersDir,
    notesDir,
    notesAssetsDir,
    backupsDir,
    petsDir,
    logsDir: join(rootDir, 'logs')
  }
}
