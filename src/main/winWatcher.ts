import { spawn, type ChildProcess } from 'node:child_process'

export type WinForegroundSample = {
  stateCode: number
  isFullscreen: boolean
  pid: number
  processName: string
  title: string
}

const WATCHER_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class WinWatch {
  [DllImport("shell32.dll")]
  public static extern int SHQueryUserNotificationState(out int pquns);
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@ -ErrorAction SilentlyContinue | Out-Null

$sb = New-Object System.Text.StringBuilder 512
while ($true) {
  $state = -1
  $hr = [WinWatch]::SHQueryUserNotificationState([ref]$state)
  if ($hr -ne 0) { $state = -1 }

  $hwnd = [WinWatch]::GetForegroundWindow()
  $procPid = [uint32]0
  $procName = ""
  $title = ""
  if ($hwnd -ne [IntPtr]::Zero) {
    $null = [WinWatch]::GetWindowThreadProcessId($hwnd, [ref]$procPid)
    $sb.Length = 0
    $len = [WinWatch]::GetWindowTextW($hwnd, $sb, $sb.Capacity)
    if ($len -gt 0) { $title = $sb.ToString() }
    if ($procPid -gt 0) {
      try { $procName = (Get-Process -Id $procPid -ErrorAction Stop).ProcessName } catch { $procName = "" }
    }
  }

  $obj = @{
    stateCode = $state
    pid = [int]$procPid
    processName = $procName
    title = $title
  }
  Write-Output ($obj | ConvertTo-Json -Compress)
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 2500
}
`.trim()

/**
 * 解析 Win32 前台监听器输出的单行 JSON；过滤自身 PID 与异常输出。
 */
export function parseWinForegroundLine(
  line: string,
  selfPid: number
): WinForegroundSample | null {
  try {
    const parsed = JSON.parse(line) as {
      stateCode?: number
      pid?: number
      processName?: string
      title?: string
    }
    const code = typeof parsed.stateCode === 'number' ? parsed.stateCode : -1
    const pid = typeof parsed.pid === 'number' ? parsed.pid : 0
    // 点桌宠自身菜单或侧边栏时不覆盖外部前台场景，防止误打断 Kazumi 安静陪看态
    if (pid === selfPid) return null
    const isFullscreen = code === 2 || code === 3 || code === 4
    return {
      stateCode: code,
      isFullscreen,
      pid,
      processName: typeof parsed.processName === 'string' ? parsed.processName : '',
      title: typeof parsed.title === 'string' ? parsed.title : ''
    }
  } catch {
    return null
  }
}

/**
 * 常驻轻量 Win32 前台与全屏状态监听器（单进程只编译一次 Add-Type，UTF-8 JSON 输出，过滤自身 PID）。
 */
export class WinForegroundWatcher {
  private child: ChildProcess | null = null
  private stdoutBuf = ''
  private stopped = false
  private restarts = 0
  private restartTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly onSample: (sample: WinForegroundSample) => void,
    private readonly selfPid: number = process.pid
  ) {}

  start(): void {
    if (process.platform !== 'win32' || this.child) return
    this.stopped = false
    this.spawnWorker()
  }

  stop(): void {
    this.stopped = true
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        // 忽略已退出的子进程
      }
      this.child = null
    }
    this.stdoutBuf = ''
  }

  private spawnWorker(): void {
    if (this.stopped) return
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WATCHER_SCRIPT],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    this.child = child
    this.stdoutBuf = ''

    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      this.stdoutBuf += chunk
      if (this.stdoutBuf.length > 65536) {
        this.stdoutBuf = this.stdoutBuf.slice(-4096)
      }
      let idx: number
      while ((idx = this.stdoutBuf.indexOf('\n')) >= 0) {
        const line = this.stdoutBuf.slice(0, idx).trim()
        this.stdoutBuf = this.stdoutBuf.slice(idx + 1)
        if (!line) continue
        this.handleLine(line)
      }
    })

    child.on('exit', () => {
      if (this.child === child) this.child = null
      if (this.stopped) return
      const delay = Math.min(30_000, 2000 * Math.pow(2, Math.min(this.restarts, 4)))
      this.restarts += 1
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null
        this.spawnWorker()
      }, delay)
    })

    child.on('error', () => {
      if (this.child === child) this.child = null
    })
  }

  private handleLine(line: string): void {
    const sample = parseWinForegroundLine(line, this.selfPid)
    if (!sample) return
    this.restarts = 0
    this.onSample(sample)
  }
}
