import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export { buildKazumiDeepLink } from '../shared/kazumiLink'

export const KAZUMI_MSIX_PREFIX = 'msix:'

type DetectOptions = {
  localAppData?: string
  exists?: (path: string) => boolean
  readDir?: (path: string) => string[]
}

function getExeCandidates(localAppData: string): string[] {
  const list = ['C:\\Program Files\\Kazumi\\kazumi.exe']
  if (localAppData) {
    list.push(
      join(localAppData, 'Programs', 'Kazumi', 'kazumi.exe'),
      join(localAppData, 'Kazumi', 'kazumi.exe')
    )
  }
  return list
}

function safeReadDir(dirPath: string): string[] {
  try {
    return readdirSync(dirPath)
  } catch {
    return []
  }
}

/**
 * 自动识别本机 Kazumi：
 * 1. 优先匹配常见便携/安装版 .exe 路径
 * 2. 若未找到，扫描 %LOCALAPPDATA%\Packages\ 识别 MSIX/商店版（如 com.flutter.kazumi_xxx!kazumi）
 */
export function detectKazumiPath(opts?: DetectOptions): string {
  const localAppData = opts?.localAppData ?? process.env['LOCALAPPDATA'] ?? ''
  const exists = opts?.exists ?? existsSync
  const readDir = opts?.readDir ?? safeReadDir

  for (const candidate of getExeCandidates(localAppData)) {
    if (exists(candidate)) return candidate
  }

  if (localAppData) {
    const packagesDir = join(localAppData, 'Packages')
    if (exists(packagesDir)) {
      const match = readDir(packagesDir).find((name) => /^com\.flutter\.kazumi_/i.test(name))
      if (match) {
        return `${KAZUMI_MSIX_PREFIX}${match}!kazumi`
      }
    }
  }

  return ''
}

/**
 * 判断保存或检测到的 Kazumi 启动目标在当前系统是否有效。
 */
export function isKazumiPathAvailable(
  kazumiPath: string,
  opts?: Pick<DetectOptions, 'localAppData' | 'exists'>
): boolean {
  const trimmed = kazumiPath.trim()
  if (!trimmed) return false
  const exists = opts?.exists ?? existsSync
  if (trimmed.startsWith(KAZUMI_MSIX_PREFIX)) {
    const localAppData = opts?.localAppData ?? process.env['LOCALAPPDATA'] ?? ''
    if (!localAppData) return false
    const aumid = trimmed.slice(KAZUMI_MSIX_PREFIX.length)
    const pfn = aumid.split('!')[0]?.trim()
    if (!pfn) return false
    return exists(join(localAppData, 'Packages', pfn))
  }
  return exists(trimmed)
}

/**
 * 启动本机 Kazumi（支持普通 .exe 透传深层链接参数与 Windows MSIX/商店版 AUMID 唤起）。
 */
export function launchKazumiExecutable(kazumiPath: string, deepLink?: string | null): boolean {
  const trimmed = kazumiPath.trim()
  if (!trimmed) return false

  if (trimmed.startsWith(KAZUMI_MSIX_PREFIX)) {
    const aumid = trimmed.slice(KAZUMI_MSIX_PREFIX.length).trim()
    if (!aumid || !/^[a-zA-Z0-9._!-]{3,160}$/.test(aumid)) return false
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${aumid}`], {
      detached: true,
      stdio: 'ignore'
    })
    child.unref()
    return true
  }

  if (!existsSync(trimmed)) return false
  const args = deepLink ? [deepLink] : []
  const child = spawn(trimmed, args, { detached: true, stdio: 'ignore' })
  child.unref()
  return true
}
