import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseAgyUsageJson } from '../shared/agyQuota'
import type { AgyQuotaBucket } from '../shared/types'

export type AgyQuotaCacheData = {
  buckets: AgyQuotaBucket[]
  updatedAt: number | null
  notifiedLowKeys: string[]
  notifiedResetKeys: string[]
}

export type AgyUsageFetchResult =
  | { ok: true; buckets: AgyQuotaBucket[] }
  | { ok: false; error: string }

const DEFAULT_AGY_CLI_PATHS = (): string[] => [
  process.env['AGY_CLI_PATH'] ?? '',
  process.env['LOCALAPPDATA'] ? join(process.env['LOCALAPPDATA'], 'agy', 'bin', 'agy.exe') : '',
  join(homedir(), '.agy', 'bin', 'agy.exe')
]

export function isAgyCliAvailable(filePath: string): boolean {
  const trimmed = filePath.trim()
  if (!trimmed) return false
  try {
    return existsSync(trimmed)
  } catch {
    return false
  }
}

/**
 * 按优先级探测官方 agy CLI 可执行文件路径：
 * 自定义路径 → 环境变量 AGY_CLI_PATH → %LOCALAPPDATA%\agy\bin\agy.exe → %USERPROFILE%\.agy\bin\agy.exe → PATH
 */
export function detectAgyCliPath(preferredPath?: string): string {
  const candidates = [preferredPath ?? '', ...DEFAULT_AGY_CLI_PATHS()]
  for (const candidate of candidates) {
    if (candidate && isAgyCliAvailable(candidate)) {
      return candidate
    }
  }

  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which'
    const out = execFileSync(cmd, ['agy'], {
      windowsHide: true,
      timeout: 2000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed && isAgyCliAvailable(trimmed)) {
        return trimmed
      }
    }
  } catch {
    // PATH 中不存在 agy 时静默回退为空字符串
  }

  return ''
}

/**
 * 检测本机 Antigravity.exe 客户端是否正在运行（仅 Windows 使用 tasklist CSV 精确首列匹配）。
 */
export function isAntigravityRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH', '/FO', 'CSV'],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        if (err || typeof stdout !== 'string') {
          resolve(false)
          return
        }
        resolve(/^"Antigravity\.exe"/im.test(stdout))
      }
    )
  })
}

function formatAgyCliError(rawMessage: string, code?: string | number): string {
  if (code === 'ENOENT') {
    return '未找到 agy.exe，请在设置中检查 CLI 路径'
  }
  const lower = rawMessage.toLowerCase()
  if (
    lower.includes('not logged in') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized') ||
    lower.includes('login') ||
    lower.includes('sign in')
  ) {
    return '请先在 Antigravity 客户端登录'
  }
  if (lower.includes('timeout') || lower.includes('killed')) {
    return '查询 agy 额度超时，请稍后重试'
  }
  const firstLine = rawMessage
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean)
  return firstLine ? firstLine.slice(0, 120) : '获取反重力额度失败'
}

/**
 * 调用官方 `agy usage --json` 获取最新额度信息（零 token 消耗）。
 */
export function fetchAgyUsage(cliPath: string): Promise<AgyUsageFetchResult> {
  if (!isAgyCliAvailable(cliPath)) {
    return Promise.resolve({ ok: false, error: '未找到 agy.exe，请在设置中检查 CLI 路径' })
  }

  return new Promise((resolve) => {
    execFile(
      cliPath,
      ['usage', '--json'],
      { windowsHide: true, timeout: 20_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          const detail = [stderr, stdout, err.message].filter(Boolean).join('\n')
          const errCode = (err as NodeJS.ErrnoException).code
          resolve({ ok: false, error: formatAgyCliError(detail, errCode) })
          return
        }
        try {
          const buckets = parseAgyUsageJson(stdout)
          resolve({ ok: true, buckets })
        } catch (parseErr) {
          const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
          resolve({ ok: false, error: formatAgyCliError(msg) })
        }
      }
    )
  })
}

export function loadAgyQuotaCache(cachePath: string): AgyQuotaCacheData {
  const empty: AgyQuotaCacheData = {
    buckets: [],
    updatedAt: null,
    notifiedLowKeys: [],
    notifiedResetKeys: []
  }
  if (!cachePath || !existsSync(cachePath)) return empty
  try {
    const raw = JSON.parse(readFileSync(cachePath, 'utf8')) as Partial<AgyQuotaCacheData>
    return {
      buckets: Array.isArray(raw.buckets) ? raw.buckets : [],
      updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : null,
      notifiedLowKeys: Array.isArray(raw.notifiedLowKeys)
        ? raw.notifiedLowKeys.filter((k): k is string => typeof k === 'string')
        : [],
      notifiedResetKeys: Array.isArray(raw.notifiedResetKeys)
        ? raw.notifiedResetKeys.filter((k): k is string => typeof k === 'string')
        : []
    }
  } catch {
    return empty
  }
}

export function saveAgyQuotaCache(cachePath: string, data: AgyQuotaCacheData): void {
  if (!cachePath) return
  try {
    writeFileSync(cachePath, JSON.stringify(data, null, 2), 'utf8')
  } catch {
    // 缓存写入失败不阻断主流程
  }
}
