#!/usr/bin/env node
/**
 * 安全构建 Windows 公开便携包（自动备份并恢复本机 release/win-unpacked/data，绝不将个人数据打进公开 ZIP）。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const RELEASE_DIR = join(ROOT, 'release')
const UNPACKED_DIR = join(RELEASE_DIR, 'win-unpacked')
const LIVE_DATA_DIR = join(UNPACKED_DIR, 'data')
const BACKUP_DIR =
  process.env['REMINNOTE_BACKUP_DIR'] ||
  resolve(ROOT, '..', '_archive', 'reminnote-live-data-backup')

function run(cmd, args, cwd = ROOT) {
  console.log(`\n> ${cmd} ${args.join(' ')}`)
  const isWinCmd =
    process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx' || /\.(cmd|bat)$/i.test(cmd))
  const res = isWinCmd
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', cmd, ...args], {
        cwd,
        stdio: 'inherit',
        shell: false
      })
    : spawnSync(cmd, args, {
        cwd,
        stdio: 'inherit',
        shell: false
      })
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`)
  }
}

function stopRunningApp() {
  if (process.platform !== 'win32') return false
  const check = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', '(Get-Process -Name ReminNote -ErrorAction SilentlyContinue).Count'],
    { encoding: 'utf8' }
  )
  const count = Number((check.stdout || '').trim() || '0')
  if (count > 0) {
    console.log(`正在停止运行中的 ReminNote (${count} 个进程)...`)
    spawnSync(
      'powershell',
      ['-NoProfile', '-Command', 'Stop-Process -Name ReminNote -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2'],
      { stdio: 'inherit' }
    )
    return true
  }
  return false
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const version = pkg.version || '2.5.0'
const zipPath = join(RELEASE_DIR, `ReminNote-v${version}-win-x64-portable.zip`)

run('npm', ['run', 'build'])
run('node', ['scripts/check-public-clean.mjs', '--skip-git', '--scan-dir', 'out'])

const hadRunning = stopRunningApp()
let backedUp = false

if (existsSync(LIVE_DATA_DIR)) {
  console.log(`备份本机运行数据到 ${BACKUP_DIR}...`)
  mkdirSync(resolve(BACKUP_DIR, '..'), { recursive: true })
  if (existsSync(BACKUP_DIR)) rmSync(BACKUP_DIR, { recursive: true, force: true })
  cpSync(LIVE_DATA_DIR, BACKUP_DIR, { recursive: true, force: true })
  backedUp = true
}

try {
  run('npx', ['electron-builder', '--win', '--x64', '--dir'])

  if (existsSync(LIVE_DATA_DIR)) {
    throw new Error('release/win-unpacked/data exists after packaging; aborting public ZIP!')
  }
  run('node', [
    'scripts/check-public-clean.mjs',
    '--skip-git',
    '--scan-dir',
    'release/win-unpacked/resources'
  ])

  if (existsSync(zipPath)) rmSync(zipPath, { force: true })
  // 随包附带 GPLv3 原文及素材声明，满足开源许可合规要求
  for (const docName of ['LICENSE', 'ASSETS-LICENSE.md', 'NOTICE.md']) {
    const srcDoc = join(ROOT, docName)
    if (existsSync(srcDoc)) {
      cpSync(srcDoc, join(UNPACKED_DIR, docName), { force: true })
    }
  }
  run('powershell', [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${UNPACKED_DIR}\\*' -DestinationPath '${zipPath}' -Force`
  ])
  console.log(`✅ 输出干净公开便携包: ${zipPath}`)
} finally {
  if (backedUp && existsSync(BACKUP_DIR)) {
    console.log('恢复本机运行数据到 release/win-unpacked/data...')
    if (existsSync(LIVE_DATA_DIR)) rmSync(LIVE_DATA_DIR, { recursive: true, force: true })
    cpSync(BACKUP_DIR, LIVE_DATA_DIR, { recursive: true, force: true })
  }
  if (hadRunning) {
    const exePath = join(UNPACKED_DIR, 'ReminNote.exe')
    if (existsSync(exePath)) {
      console.log('重新启动 ReminNote.exe...')
      const child = spawn(exePath, [], {
        cwd: UNPACKED_DIR,
        detached: true,
        stdio: 'ignore'
      })
      child.unref()
    }
  }
}
