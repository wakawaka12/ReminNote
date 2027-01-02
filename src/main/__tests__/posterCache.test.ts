import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configurePublicEndpoints, resetPublicEndpoints } from '../../shared/endpoints'
import { getOrFetchPoster, resolveCachedPoster, warmupPosterCache } from '../posterCache'
import { resolveDataPaths, type DataPaths } from '../paths'

describe('posterCache', () => {
  let tempRoot: string
  let paths: DataPaths

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'reminnote-posters-'))
    paths = resolveDataPaths(tempRoot)
  })

  afterEach(() => {
    resetPublicEndpoints()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('首次未命中时下载落盘，二次读取直接命中本地文件不走网络', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const fetcher = vi.fn(async () => {
      return new Response(pngBytes, {
        status: 200,
        headers: { 'content-type': 'image/png' }
      })
    }) as unknown as typeof fetch

    const url = 'https://lain.bgm.tv/pic/cover/m/demo.jpg'
    const first = await getOrFetchPoster(paths.postersDir, url, fetcher)
    expect(first).not.toBeNull()
    expect(first!.mime).toBe('image/png')
    expect(existsSync(first!.filePath)).toBe(true)
    expect(readFileSync(first!.filePath)).toEqual(Buffer.from(pngBytes))
    expect(fetcher).toHaveBeenCalledTimes(1)

    const second = await getOrFetchPoster(paths.postersDir, url, fetcher)
    expect(second).toEqual(first)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(resolveCachedPoster(paths.postersDir, url)).toEqual(first)
  })

  it('可选反代失败时自动回退官方源并落盘', async () => {
    configurePublicEndpoints({ bangumiImgProxyPrefix: 'https://proxy.example.com/bgm-img' })
    const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7])
    const calledUrls: string[] = []
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const target = String(input)
      calledUrls.push(target)
      if (target.startsWith('https://proxy.example.com/bgm-img/')) {
        return new Response('Bad Gateway', { status: 502 })
      }
      return new Response(jpgBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' }
      })
    }) as unknown as typeof fetch

    const res = await getOrFetchPoster(
      paths.postersDir,
      'https://lain.bgm.tv/pic/cover/m/fallback.jpg',
      fetcher
    )
    expect(res).not.toBeNull()
    expect(calledUrls).toEqual([
      'https://proxy.example.com/bgm-img/pic/cover/m/fallback.jpg',
      'https://lain.bgm.tv/pic/cover/m/fallback.jpg'
    ])
  })

  it('拒绝非 image/* 响应与非白名单域名', async () => {
    const htmlFetcher = vi.fn(async () => {
      return new Response('<html>error</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      })
    }) as unknown as typeof fetch

    const badMime = await getOrFetchPoster(
      paths.postersDir,
      'https://lain.bgm.tv/pic/cover/m/html.jpg',
      htmlFetcher
    )
    expect(badMime).toBeNull()

    const badHost = await getOrFetchPoster(
      paths.postersDir,
      'https://evil.example.com/pic.jpg',
      htmlFetcher
    )
    expect(badHost).toBeNull()
    expect(htmlFetcher).toHaveBeenCalledTimes(1)
  })

  it('同一 URL 并发请求去重，仅发起一次网络请求', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const fetcher = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 25))
      return new Response(bytes, {
        status: 200,
        headers: { 'content-type': 'image/png' }
      })
    }) as unknown as typeof fetch

    const url = 'https://lain.bgm.tv/pic/cover/m/dedup.png'
    const [a, b] = await Promise.all([
      getOrFetchPoster(paths.postersDir, url, fetcher),
      getOrFetchPoster(paths.postersDir, url, fetcher)
    ])
    expect(a).not.toBeNull()
    expect(a).toEqual(b)
    expect(fetcher).toHaveBeenCalledTimes(1)

    // warmupPosterCache 自动跳过已缓存文件
    await warmupPosterCache(paths.postersDir, [url, null, undefined], 2, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('拒绝魔数不符的伪造 image/png 响应', async () => {
    const fakeFetcher = vi.fn(async () => {
      return new Response('<html>not png</html>', {
        status: 200,
        headers: { 'content-type': 'image/png' }
      })
    }) as unknown as typeof fetch

    const res = await getOrFetchPoster(
      paths.postersDir,
      'https://lain.bgm.tv/pic/cover/m/fake.png',
      fakeFetcher
    )
    expect(res).toBeNull()
  })
})
