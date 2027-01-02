import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DEFAULT_MAX_BYTES = 512 * 1024

function formatErrorDetail(err: unknown): string {
  if (err instanceof Error) {
    return err.stack || `${err.name}: ${err.message}`
  }
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

/**
 * 极轻量运行异常日志：仅在真正发生异常时按需建目录并追加写入 `error.log`，
 * 超过 maxBytes（默认 512KB）自动轮转为 `error.log.1`，所有 I/O 错误静默吞掉防止二次崩溃。
 */
export function appendErrorLog(
  logsDir: string,
  source: string,
  err: unknown,
  maxBytes = DEFAULT_MAX_BYTES
): void {
  try {
    mkdirSync(logsDir, { recursive: true })
    const logPath = join(logsDir, 'error.log')
    if (existsSync(logPath) && statSync(logPath).size >= maxBytes) {
      const backupPath = join(logsDir, 'error.log.1')
      renameSync(logPath, backupPath)
    }
    const line = `[${new Date().toISOString()}] [${source}] ${formatErrorDetail(err)}\n`
    appendFileSync(logPath, line, 'utf8')
  } catch {
    // 写日志失败不影响主进程稳定运行
  }
}
