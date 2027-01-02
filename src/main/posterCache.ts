import { createHash } from 'node:crypto'
import { existsSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPosterCandidateUrls, normalizePosterUrl } from '../shared/anime'
import { getEndpointHostname, getPublicEndpoints } from '../shared/endpoints'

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

function extFromContentType(contentType: string): { ext: string; mime: string } {
  const lower = contentType.toLowerCase()
  if (lower.includes('image/png')) return { ext: '.png', mime: 'image/png' }
  if (lower.includes('image/webp')) return { ext: '.webp', mime: 'image/webp' }
  if (lower.includes('image/gif')) return { ext: '.gif', mime: 'image/gif' }
  return { ext: '.jpg', mime: 'image/jpeg' }
}

export function resolveCachedPoster(postersDir: string, normalizedUrl: string): CachedPoster | null {
  const hash = getPosterCacheKey(normalizedUrl)
  for (const { ext, mime } of EXT_MIME_PAIRS) {
    const filePath = join(postersDir, `${hash}${ext}`)
    if (!existsSync(filePath)) continue
    try {
      if (statSync(filePath).size > 0) {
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
          const contentType = res.headers.get('content-type') ?? ''
          if (!contentType.toLowerCase().startsWith('image/')) continue
          const arrayBuf = await res.arrayBuffer()
          if (arrayBuf.byteLength === 0) continue

          const { ext, mime } = extFromContentType(contentType)
          const filePath = join(postersDir, `${hash}${ext}`)
          const tmpPath = `${filePath}.tmp`
          writeFileSync(tmpPath, Buffer.from(arrayBuf))
          renameSync(tmpPath, filePath)
          return { filePath, mime }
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
