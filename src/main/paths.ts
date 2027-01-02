import { mkdirSync } from 'node:fs'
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

/**
 * 解析并确保便携数据目录存在。
 * 优先级：显式参数 > REMINNOTE_DATA_DIR 环境变量 > 调用方传入的默认目录（或当前工作目录/data）。
 */
export function resolveDataPaths(baseDir?: string): DataPaths {
  const rootDir = baseDir ?? process.env['REMINNOTE_DATA_DIR'] ?? join(process.cwd(), 'data')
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
