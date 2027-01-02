import { existsSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol } from 'electron'
import type { DataPaths } from './paths'
import { isSafeSkinId, resolveBuiltinPetsDir, resolveSafeSkinFilePath } from './petSkins'
import { getOrFetchPoster } from './posterCache'

export type AssetProtocolDeps = {
  getDataPaths: () => DataPaths | null
  isPackaged: () => boolean
}

/**
 * 注册自定义协议 `remin-asset://`，安全读取持久化番剧封面缓存、桌宠皮肤与本地附件图片。
 * 严格校验证件扩展名、realpath 目录边界及 `X-Content-Type-Options: nosniff`。
 */
export function registerAssetProtocol({ getDataPaths, isPackaged }: AssetProtocolDeps): void {
  protocol.handle('remin-asset', async (req) => {
    const dataPaths = getDataPaths()
    if (!dataPaths) return new Response('Not ready', { status: 503 })
    const parsed = new URL(req.url)

    if (parsed.hostname === 'poster') {
      const rawUrl = parsed.searchParams.get('url')
      if (!rawUrl) return new Response('Bad Request', { status: 400 })
      const cached = await getOrFetchPoster(dataPaths.postersDir, rawUrl, (u, init) =>
        net.fetch(u instanceof URL ? u.href : u, init)
      )
      if (!cached) return new Response('Not Found', { status: 404 })
      try {
        const buf = await readFile(cached.filePath)
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            'Content-Type': cached.mime,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=31536000, immutable'
          }
        })
      } catch {
        return new Response('Not Found', { status: 404 })
      }
    }

    if (parsed.hostname === 'pet-builtin' || parsed.hostname === 'pet-user') {
      const parts = parsed.pathname.replace(/^\/+/, '').split('/')
      let skinId = ''
      let relFile = ''
      try {
        skinId = decodeURIComponent(parts[0] ?? '')
        relFile = parts
          .slice(1)
          .map((p) => decodeURIComponent(p))
          .join('/')
      } catch {
        return new Response('Bad Request', { status: 400 })
      }
      if (!isSafeSkinId(skinId) || !relFile) {
        return new Response('Bad Request', { status: 400 })
      }
      const rootPetsDir =
        parsed.hostname === 'pet-builtin' ? resolveBuiltinPetsDir(isPackaged()) : dataPaths.petsDir
      const skinDir = join(rootPetsDir, skinId)
      const filePath = resolveSafeSkinFilePath(skinDir, relFile)
      if (!filePath || !existsSync(filePath)) {
        return new Response('Not Found', { status: 404 })
      }
      if (!/\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(filePath)) {
        return new Response('Forbidden', { status: 403 })
      }
      const resp = await net.fetch(pathToFileURL(filePath).href)
      const headers = new Headers(resp.headers)
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(resp.body, { status: resp.status, headers })
    }

    let safeName = ''
    try {
      safeName = basename(decodeURIComponent(parsed.pathname))
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
    if (!safeName || !/\.(png|jpe?g|webp|gif)$/i.test(safeName)) {
      return new Response('Bad Request', { status: 400 })
    }
    const filePath = join(dataPaths.attachmentsDir, safeName)
    if (!existsSync(filePath)) return new Response('Not Found', { status: 404 })
    try {
      const realRoot = realpathSync(dataPaths.attachmentsDir)
      const realTarget = realpathSync(filePath)
      const prefix =
        realRoot.endsWith('\\') || realRoot.endsWith('/')
          ? realRoot
          : `${realRoot}${process.platform === 'win32' ? '\\' : '/'}`
      const inRoot =
        process.platform === 'win32'
          ? realTarget.toLowerCase().startsWith(prefix.toLowerCase())
          : realTarget.startsWith(prefix)
      if (!inRoot) {
        return new Response('Forbidden', { status: 403 })
      }
    } catch {
      return new Response('Not Found', { status: 404 })
    }
    const resp = await net.fetch(pathToFileURL(filePath).href)
    const headers = new Headers(resp.headers)
    headers.set('X-Content-Type-Options', 'nosniff')
    return new Response(resp.body, { status: resp.status, headers })
  })
}
