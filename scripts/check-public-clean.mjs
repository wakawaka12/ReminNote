#!/usr/bin/env node
/**
 * 公开仓与公开产物防泄漏门禁脚本（零硬编码个人域名/IP/Token）。
 * 动态读取本机 gitignored 的 data/endpoints.json 与 mobile/.env.local（若存在），
 * 校验 git 暂存/跟踪文件及指定 --scan-dir 构建目录中均不含个人私密配置或本机硬编码路径。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

const args = process.argv.slice(2)
const scanDirs = []
let skipGit = false

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--scan-dir' && args[i + 1]) {
    scanDirs.push(resolve(ROOT, args[++i]))
  } else if (args[i] === '--skip-git') {
    skipGit = true
  }
}

const FORBIDDEN_GIT_FILE_PATTERNS = [
  /(^|\/)\.env$/i,
  /(^|\/)\.env\.local$/i,
  /(^|\/)\.env\..*\.local$/i,
  /(^|\/)data\/endpoints\.json$/i,
  /\.sqlite(-wal|-shm)?$/i,
  /(^|\/)keystore\.properties$/i,
  /\.(jks|keystore)$/i
]

const FORBIDDEN_DIR_FILE_PATTERNS = [
  /(^|\/)endpoints\.json$/i,
  /\.sqlite(-wal|-shm)?$/i,
  /(^|\/)\.env\.local$/i,
  /(^|\/)keystore\.properties$/i,
  /\.(jks|keystore)$/i
]

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.json', '.md', '.yml', '.yaml',
  '.html', '.css', '.xml', '.gradle', '.java', '.kt', '.properties', '.txt', '.sh', '.ps1'
])

const STATIC_TEXT_RULES = [
  { name: '硬编码配对码 (RNPAIR)', regex: /RNPAIR:[A-Za-z0-9+/_=-]{20,}/ },
  { name: '本机硬编码 agy 路径', regex: /D:\\\\tools\\\\agy|D:\\tools\\agy/i },
  { name: '本机硬编码 Kazumi 路径', regex: /D:\\\\Kazumi\\\\|D:\\Kazumi\\/i },
  {
    name: '本机用户目录硬编码',
    regex: /C:\\\\Users\\\\(?!demo\b|example\b|username\b)[A-Za-z0-9._-]+|C:\\Users\\(?!demo\b|example\b|username\b)[A-Za-z0-9._-]+/i
  },
  { name: '个人服务器别名 (my-vps)', regex: /\bmy-vps\b/i },
  { name: '个人关联项目名 (PhoneBox)', regex: /\bPhoneBox\b/i },
  { name: '疑似 GitHub Token', regex: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { name: '疑似 API Key', regex: /\bsk-[A-Za-z0-9_-]{32,}\b/ },
  { name: '疑似私钥块', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }
]

// 排除允许出现示例或自身校验正则的文件
const RULE_ALLOWLIST = new Set([
  'scripts/check-public-clean.mjs',
  'endpoints.example.json'
])

function collectDynamicForbiddenTokens() {
  const tokens = new Set()

  const addUrlTokens = (raw) => {
    if (!raw || typeof raw !== 'string') return
    const trimmed = raw.trim()
    if (!trimmed) return
    try {
      const parsed = new URL(trimmed)
      const host = parsed.hostname.toLowerCase()
      if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.endsWith('.example.com') && host !== 'bgm.tv' && host !== 'api.bgm.tv' && host !== 'lain.bgm.tv') {
        tokens.add(host)
      }
    } catch {
      // 非标准 URL 跳过
    }
  }

  // 1) 读取本机 gitignored data/endpoints.json
  const endpointsPath = join(ROOT, 'data', 'endpoints.json')
  if (existsSync(endpointsPath)) {
    try {
      const obj = JSON.parse(readFileSync(endpointsPath, 'utf8'))
      for (const value of Object.values(obj)) addUrlTokens(value)
    } catch {
      // 忽略损坏文件
    }
  }

  // 2) 读取本机 gitignored release/win-unpacked/data/endpoints.json
  const liveEndpointsPath = join(ROOT, 'release', 'win-unpacked', 'data', 'endpoints.json')
  if (existsSync(liveEndpointsPath)) {
    try {
      const obj = JSON.parse(readFileSync(liveEndpointsPath, 'utf8'))
      for (const value of Object.values(obj)) addUrlTokens(value)
    } catch {
      // 忽略
    }
  }

  // 3) 读取本机 gitignored mobile/.env.local
  const envLocalPath = join(ROOT, 'mobile', '.env.local')
  if (existsSync(envLocalPath)) {
    const text = readFileSync(envLocalPath, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq < 0) continue
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      addUrlTokens(val)
    }
  }

  return Array.from(tokens)
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue
      walkFiles(full, out)
    } else if (st.isFile()) {
      out.push(full)
    }
  }
  return out
}

function toPosixRel(absPath) {
  return relative(ROOT, absPath).replace(/\\/g, '/')
}

function scanTextFile(absPath, relPath, dynamicTokens, violations) {
  if (RULE_ALLOWLIST.has(relPath)) return
  const ext = extname(absPath).toLowerCase()
  if (!TEXT_EXTENSIONS.has(ext)) return
  let content
  try {
    const st = statSync(absPath)
    if (st.size > 4 * 1024 * 1024) return
    content = readFileSync(absPath, 'utf8')
  } catch {
    return
  }

  for (const token of dynamicTokens) {
    if (content.toLowerCase().includes(token)) {
      violations.push(`[个人域名/端点泄漏] ${relPath} 包含 "${token}"`)
    }
  }

  for (const rule of STATIC_TEXT_RULES) {
    if (rule.regex.test(content)) {
      violations.push(`[${rule.name}] ${relPath}`)
    }
  }
}

const dynamicTokens = collectDynamicForbiddenTokens()
const violations = []

if (!skipGit) {
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const relPath of tracked) {
    for (const pat of FORBIDDEN_GIT_FILE_PATTERNS) {
      if (pat.test(relPath)) {
        violations.push(`[禁止入库文件] ${relPath}`)
      }
    }
    const absPath = join(ROOT, relPath)
    if (existsSync(absPath)) {
      scanTextFile(absPath, relPath, dynamicTokens, violations)
    }
  }
}

for (const dir of scanDirs) {
  const files = walkFiles(dir)
  for (const absPath of files) {
    const relPath = toPosixRel(absPath)
    for (const pat of FORBIDDEN_DIR_FILE_PATTERNS) {
      if (pat.test(relPath)) {
        violations.push(`[禁止进入产物] ${relPath}`)
      }
    }
    scanTextFile(absPath, relPath, dynamicTokens, violations)
  }
}

if (violations.length > 0) {
  console.error(`❌ 防泄漏门禁未通过（共 ${violations.length} 项）：`)
  for (const v of violations) console.error(`  - ${v}`)
  process.exit(1)
}

console.log(
  `✅ 防泄漏门禁通过（动态检测词 ${dynamicTokens.length} 个${scanDirs.length ? `，已扫描 ${scanDirs.length} 个产物目录` : ''}）`
)
