#!/usr/bin/env node
/**
 * Android 多变体 / 多版本打包脚本：
 *   node scripts/build-android.mjs --variant public|personal|all [--coexist] [--version X.Y.Z]
 *
 * - public：强制使用 `vite build --mode public`（清空 VITE_BGM_*），执行防泄漏门禁后产出
 *           release/ReminNote-v<ver>-android.apk
 * - personal：读取 mobile/.env.local，产出 release/ReminNote-v<ver>-android-personal.apk；
 *             若传入 --coexist，使用 `.personal` 包名后缀与独立应用名支持与公开版同机共存。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const MOBILE_DIR = join(ROOT, 'mobile')
const ANDROID_DIR = join(MOBILE_DIR, 'android')
const RELEASE_DIR = join(ROOT, 'release')

function parseArgs(argv) {
  let variant = 'public'
  let coexist = false
  let version = ''
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--variant' && argv[i + 1]) variant = argv[++i]
    else if (a === '--coexist') coexist = true
    else if (a === '--version' && argv[i + 1]) version = argv[++i].trim()
  }
  if (!['public', 'personal', 'all'].includes(variant)) {
    throw new Error(`Invalid --variant: ${variant} (expected public|personal|all)`)
  }
  return { variant, coexist, version }
}

function versionToCode(ver) {
  const m = ver.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!m) return 20500
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3])
}

function resolveBuildEnv() {
  const env = { ...process.env }

  // 1) 自动探测 ANDROID_HOME（环境变量 → local.properties → %LOCALAPPDATA%\Android\Sdk）
  if (!env['ANDROID_HOME']) {
    if (env['ANDROID_SDK_ROOT'] && existsSync(env['ANDROID_SDK_ROOT'])) {
      env['ANDROID_HOME'] = env['ANDROID_SDK_ROOT']
    } else {
      const localProps = join(ANDROID_DIR, 'local.properties')
      if (existsSync(localProps)) {
        const line = readFileSync(localProps, 'utf8')
          .split(/\r?\n/)
          .find((l) => l.trim().startsWith('sdk.dir='))
        if (line) {
          const rawDir = line.slice(line.indexOf('=') + 1).trim().replace(/\\:/g, ':').replace(/\\\\/g, '\\')
          if (rawDir && existsSync(rawDir)) env['ANDROID_HOME'] = rawDir
        }
      }
      if (!env['ANDROID_HOME'] && env['LOCALAPPDATA']) {
        const defaultSdk = join(env['LOCALAPPDATA'], 'Android', 'Sdk')
        if (existsSync(defaultSdk)) env['ANDROID_HOME'] = defaultSdk
      }
    }
  }

  // 2) 自动探测 JAVA_HOME（优先环境变量，否则扫描 ~/.jdks/）
  if (!env['JAVA_HOME']) {
    const jdksDir = join(homedir(), '.jdks')
    if (existsSync(jdksDir)) {
      const javaBin = process.platform === 'win32' ? 'java.exe' : 'java'
      const candidates = readdirSync(jdksDir).sort().reverse()
      for (const name of candidates) {
        const dir = join(jdksDir, name)
        if (existsSync(join(dir, 'bin', javaBin))) {
          env['JAVA_HOME'] = dir
          break
        }
      }
    }
  }

  return env
}

function run(cmd, args, cwd, env) {
  console.log(`\n> [${cwd}] ${cmd} ${args.join(' ')}`)
  const isWinBatch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd) || (process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx'))
  const res = isWinBatch
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', cmd, ...args], {
        cwd,
        env,
        stdio: 'inherit',
        shell: false
      })
    : spawnSync(cmd, args, {
        cwd,
        env,
        stdio: 'inherit',
        shell: false
      })
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`)
  }
}

function buildOneVariant(variant, version, versionCode, coexist, env) {
  const isPublic = variant === 'public'
  console.log(`\n=== Building Android [${variant}] v${version} (${versionCode}) ===`)

  if (isPublic && !existsSync(join(ANDROID_DIR, 'keystore.properties'))) {
    throw new Error('缺少 mobile/android/keystore.properties，已禁止公开打包静默生成未签名 APK')
  }

  run('npm', ['run', isPublic ? 'build:public' : 'build:personal'], MOBILE_DIR, env)
  run('npx', ['cap', 'sync', 'android'], MOBILE_DIR, env)

  if (isPublic) {
    run(
      'node',
      [
        'scripts/check-public-clean.mjs',
        '--skip-git',
        '--scan-dir',
        'mobile/dist',
        '--scan-dir',
        'mobile/android/app/src/main/assets/public'
      ],
      ROOT,
      env
    )
  }

  const gradleArgs = [
    ':app:assembleRelease',
    `-PversionNameOverride=${version}`,
    `-PversionCodeOverride=${versionCode}`
  ]
  if (!isPublic && coexist) {
    gradleArgs.push('-PappIdSuffix=.personal', '-PappLabel=ReminNote Personal')
  }

  const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'
  run(gradleCmd, gradleArgs, ANDROID_DIR, env)

  const apkSrc = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
  const unsignedFallback = join(
    ANDROID_DIR,
    'app',
    'build',
    'outputs',
    'apk',
    'release',
    'app-release-unsigned.apk'
  )
  const finalSrc = existsSync(apkSrc) ? apkSrc : unsignedFallback
  if (!existsSync(finalSrc)) {
    throw new Error(`APK output not found at ${apkSrc}`)
  }

  mkdirSync(RELEASE_DIR, { recursive: true })
  const outName = isPublic
    ? `ReminNote-v${version}-android.apk`
    : coexist
      ? `ReminNote-v${version}-android-personal-coexist.apk`
      : `ReminNote-v${version}-android-personal.apk`
  const outPath = join(RELEASE_DIR, outName)
  copyFileSync(finalSrc, outPath)
  console.log(`✅ 输出 APK: ${outPath}`)
}

const { variant, coexist, version: versionArg } = parseArgs(process.argv.slice(2))
const mobilePkg = JSON.parse(readFileSync(join(MOBILE_DIR, 'package.json'), 'utf8'))
const version = versionArg || mobilePkg.version || '2.5.0'
const versionCode = versionToCode(version)
const env = resolveBuildEnv()

const targets = variant === 'all' ? ['public', 'personal'] : [variant]
for (const target of targets) {
  buildOneVariant(target, version, versionCode, coexist, env)
}
