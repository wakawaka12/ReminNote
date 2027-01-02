import { execFile } from 'node:child_process'
import type { FullscreenInfo } from '../shared/types'

const STATE_LABELS: Record<number, string> = {
  1: '离开 / 屏保',
  2: '全屏应用占用 (BUSY)',
  3: '全屏独占游戏 / 视频 (D3D_FULL_SCREEN)',
  4: '演示模式 (PRESENTATION_MODE)',
  5: '正常桌面 (ACCEPTS_NOTIFICATIONS)',
  6: '安静时间 (QUIET_TIME)',
  7: '应用商店应用运行中'
}

// 复用 Windows 官方 shell32.dll API：按需低开销查询，不常驻后台脚本
const PS_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinNotif {
  [DllImport("shell32.dll")]
  public static extern int SHQueryUserNotificationState(out int pquns);
}
"@ -ErrorAction SilentlyContinue | Out-Null
$state = 0
$hr = [WinNotif]::SHQueryUserNotificationState([ref]$state)
if ($hr -eq 0) { Write-Output $state } else { Write-Output -1 }
`.trim()

export function queryFullscreenState(): Promise<FullscreenInfo> {
  if (process.platform !== 'win32') {
    return Promise.resolve({ stateCode: 5, label: '非 Windows 环境（跳过）', isFullscreen: false })
  }

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PS_SCRIPT],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({ stateCode: -1, label: `检测失败：${err.message}`, isFullscreen: false })
          return
        }
        const code = Number.parseInt(stdout.trim(), 10)
        if (!Number.isFinite(code) || code < 0) {
          resolve({ stateCode: -1, label: '检测返回异常', isFullscreen: false })
          return
        }
        const isFullscreen = code === 2 || code === 3 || code === 4
        resolve({
          stateCode: code,
          label: STATE_LABELS[code] ?? `未知状态 (${code})`,
          isFullscreen
        })
      }
    )
  })
}
