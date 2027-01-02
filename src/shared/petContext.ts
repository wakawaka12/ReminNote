import type { PetContextScene } from './types'

export type ForegroundSnapshot = {
  isFullscreen: boolean
  processName: string
  title: string
  now: Date
  dayBoundaryHour: number
}

const CODING_PROCESSES = new Set([
  'code',
  'code - insiders',
  'cursor',
  'windsurf',
  'antigravity',
  'idea64',
  'pycharm64',
  'webstorm64',
  'clion64',
  'goland64',
  'rider64',
  'devenv',
  'windowsterminal',
  'pwsh',
  'powershell',
  'nvim',
  'zed'
])

const BROWSER_PROCESSES = new Set([
  'chrome',
  'msedge',
  'firefox',
  'brave',
  'arc',
  'vivaldi',
  'opera'
])

const VIDEO_TITLE_RE = /bilibili|哔哩哔哩|b站|youtube|twitch|acfun|爱奇艺|腾讯视频|优酷/i

/**
 * 纯本地前台窗口场景分类器（绝不联网，可单测）。
 * 优先级：全屏独占 > Kazumi 看番陪看 > 深夜熬夜犯困 > 写代码 > 视频摸鱼 > 普通。
 */
export function classifyForegroundContext(snapshot: ForegroundSnapshot): PetContextScene {
  if (snapshot.isFullscreen) return 'fullscreen'

  const proc = snapshot.processName.trim().toLowerCase().replace(/\.exe$/i, '')
  const title = snapshot.title.trim()

  if (proc.includes('kazumi') || /\bkazumi\b/i.test(title)) {
    return 'anime'
  }

  const hour = snapshot.now.getHours()
  const boundary = Math.max(0, Math.min(6, snapshot.dayBoundaryHour))
  if (boundary >= 1 && hour >= 1 && hour < boundary) {
    return 'late_night'
  }

  if (CODING_PROCESSES.has(proc)) {
    return 'coding'
  }

  if ((BROWSER_PROCESSES.has(proc) || !proc) && VIDEO_TITLE_RE.test(title)) {
    return 'video'
  }

  return 'normal'
}
