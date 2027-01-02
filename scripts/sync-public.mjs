#!/usr/bin/env node
/**
 * 安全同步当前 main 文件树到 public/main（零私有历史 + 自动防泄漏门禁 + GitHub noreply 匿名邮箱）。
 *
 * 用法：
 *   node scripts/sync-public.mjs [--message "commit msg"] [--reset-root]
 *
 * - 默认模式：基于 public/main 创建单父快照提交并 fast-forward 推送
 * - --reset-root：重建单根提交快照并 --force-with-lease 推送（用于清理旧公开提交元数据）
 */
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

const args = process.argv.slice(2)
let message = ''
let resetRoot = false

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--message' && args[i + 1]) {
    message = args[++i]
  } else if (args[i] === '--reset-root') {
    resetRoot = true
  }
}

const authorName = process.env['PUBLIC_GIT_AUTHOR_NAME'] || 'wakawaka12'
const authorEmail =
  process.env['PUBLIC_GIT_AUTHOR_EMAIL'] || '142855557+wakawaka12@users.noreply.github.com'

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: authorName,
  GIT_AUTHOR_EMAIL: authorEmail,
  GIT_COMMITTER_NAME: authorName,
  GIT_COMMITTER_EMAIL: authorEmail
}

// 1. 先过防泄漏门禁
execFileSync('node', ['scripts/check-public-clean.mjs'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false
})

// 2. 获取远端 public/main
execFileSync('git', ['fetch', 'public', 'main'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false
})

const commitMessage =
  message.trim() ||
  execFileSync('git', ['log', '-1', '--format=%s', 'main'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: false
  }).trim()

const treeArgs = ['commit-tree', 'main^{tree}']
if (!resetRoot) {
  treeArgs.push('-p', 'public/main')
}
treeArgs.push('-m', commitMessage)

const newSha = execFileSync('git', treeArgs, {
  cwd: ROOT,
  env: gitEnv,
  encoding: 'utf8',
  shell: false
}).trim()

const pushArgs = ['push', 'public']
if (resetRoot) pushArgs.push('--force-with-lease')
pushArgs.push(`${newSha}:refs/heads/main`)

execFileSync('git', pushArgs, {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false
})

execFileSync('git', ['fetch', 'public', 'main'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false
})

console.log(`✅ 已同步公开仓 public/main -> ${newSha.slice(0, 7)}（author=${authorName} <${authorEmail}>）`)
