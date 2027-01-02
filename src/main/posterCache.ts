import { createHash } from 'node:crypto'
import { existsSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPosterCandidateUrls, normalizePosterUrl } from '../shared/anime'
import { getEndpointHostname, getPublicEndpoints } from '../shared/endpoints'

const MAX_POSTER_BYTES = 10 * 1024 * 1024

function detectPosterMagic(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' }
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' }
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' }
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return { ext: '.gif', mime: 'image/gif' }
  }
  return null
}

/**
 * 轻量 LRU 封面缓存裁剪（防止长期使用无限膨胀）。
 */
export function prunePosterCache(
  postersDir: string,
  maxFiles = 600,
  maxBytes = 150 * 1024 * 1024
): void {
  if (!existsSync(postersDir)) return
  const entries: { path: string; size: number; mtimeMs: number }[] = []
  let totalBytes = 0
  for (const name of readdirSync(postersDir)) {
    const filePath = join(postersDir, name)
    try {
      const st = statSync(filePath)
      if (!st.isFile()) continue
      entries.push({ path: filePath, size: st.size, mtimeMs: st.mtimeMs })
      totalBytes += st.size
    } catch {
      // 忽略单个异常文件
    }
  }
  if (entries.length <= maxFiles && totalBytes <= maxBytes) return
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs)
  let remainingFiles = entries.length
  let remainingBytes = totalBytes
  for (const item of entries) {
    if (remainingFiles <= maxFiles && remainingBytes <= maxBytes) break
    try {
      unlinkSync(item.path)
      remainingFiles -= 1
      remainingBytes -= item.size
    } catch {
      // 忽略清理失败
    }
  }
}

export type CachedPoster = {
  filePath: string
  mime: string
}

const EXT_MIME_PAIRS: { ext: string; mime: string }[] = [
  { ext: '.jpg', mime: 'image/jpeg' },
  { ext: '.png', mime: 'image/png' },
  { ext: '.webp', mime: 'image/webp' },
  { ext: '.gif', mime: 'image/gif' }
]

const inFlight = new Map<string, Promise<CachedPoster | null>>()
let posterWriteCount = 0

export function getPosterCacheKey(normalizedUrl: string): string {
  return createHash('sha1').update(normalizedUrl).digest('hex')
}

export function isAllowedPosterUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    const proxyHost = getEndpointHostname(getPublicEndpoints().bangumiImgProxyPrefix)
    return (
      (Boolean(proxyHost) && host === proxyHost) ||
      host === 'lain.bgm.tv' ||
      host.endsWith('.bgm.tv') ||
      host.endsWith('.bangumi.tv')
    )
  } catch {
    return false
  }
}

export function resolveCachedPoster(postersDir: string, normalizedUrl: string): CachedPoster | null {
  const hash = getPosterCacheKey(normalizedUrl)
  for (const { ext, mime } of EXT_MIME_PAIRS) {
    const filePath = join(postersDir, `${hash}${ext}`)
    if (!existsSync(filePath)) continue
    try {
      if (statSync(filePath).size > 0) {
        try {
          const now = new Date()
          utimesSync(filePath, now, now)
        } catch {
          // 忽略 mtime 更新失败
        }
        return { filePath, mime }
      }
    } catch {
      // 忽略单个文件异常，继续检查其他后缀
    }
  }
  return null
}

/**
 * 读取本地缓存的番剧封面；未命中时按「VPS 反代优先 → 官方回退」下载并原子落盘到 data/posters/。
 */
export async function getOrFetchPoster(
  postersDir: string,
  rawUrl: string,
  fetcher: typeof fetch = fetch
): Promise<CachedPoster | null> {
  const normalized = normalizePosterUrl(rawUrl)
  if (!normalized || !isAllowedPosterUrl(normalized)) return null

  const hit = resolveCachedPoster(postersDir, normalized)
  if (hit) return hit

  const hash = getPosterCacheKey(normalized)
  const inflightKey = `${postersDir}::${hash}`
  const existingTask = inFlight.get(inflightKey)
  if (existingTask) return existingTask

  const task = (async (): Promise<CachedPoster | null> => {
    const candidates = buildPosterCandidateUrls(normalized)
    for (const candidateUrl of candidates) {
      if (!isAllowedPosterUrl(candidateUrl)) continue
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 10_000)
        try {
          const res = await fetcher(candidateUrl, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'ReminNote/2.0'
            }
          })
          if (!res.ok) continue
          if (res.url && !isAllowedPosterUrl(res.url)) continue
          const contentType = res.headers.get('content-type') ?? ''
          if (!contentType.toLowerCase().startsWith('image/')) continue
          const contentLen = Number(res.headers.get('content-length') ?? 0)
          if (contentLen > MAX_POSTER_BYTES) continue
          const arrayBuf = await res.arrayBuffer()
          if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_POSTER_BYTES) continue
          const buf = Buffer.from(arrayBuf)
          const magic = detectPosterMagic(buf)
          if (!magic) continue

          const filePath = join(postersDir, `${hash}${magic.ext}`)
          const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
          writeFileSync(tmpPath, buf)
          renameSync(tmpPath, filePath)
          posterWriteCount += 1
          if (posterWriteCount % 20 === 0) {
            prunePosterCache(postersDir)
          }
          return { filePath, mime: magic.mime }
        } finally {
          clearTimeout(timer)
        }
      } catch {
        // 单条线路失败时自动尝试下一条候选线路
      }
    }
    return null
  })()

  inFlight.set(inflightKey, task)
  try {
    return await task
  } finally {
    inFlight.delete(inflightKey)
  }
}

/**
 * 后台低并发静默预热封面缓存（自动跳过已缓存文件）。
 */
export async function warmupPosterCache(
  postersDir: string,
  urls: (string | null | undefined)[],
  concurrency = 4,
  fetcher: typeof fetch = fetch
): Promise<void> {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const raw of urls) {
    const normalized = normalizePosterUrl(raw)
    if (!normalized || !isAllowedPosterUrl(normalized)) continue
    const key = getPosterCacheKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    if (resolveCachedPoster(postersDir, normalized)) continue
    unique.push(normalized)
  }
  if (unique.length === 0) return

  let cursor = 0
  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), unique.length) }, async () => {
    while (cursor < unique.length) {
      const idx = cursor++
      await getOrFetchPoster(postersDir, unique[idx], fetcher)
    }
  })
  await Promise.all(workers)
}
