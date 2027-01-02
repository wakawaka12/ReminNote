import { timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type LocalBridgeBinary = {
  data: Buffer
  contentType: string
  cacheControl?: string
}

export type LocalBridgeDeps = {
  getSnapshot: () => unknown
  getPoster: (animeId: string) => Promise<LocalBridgeBinary | null>
  getPetAvatar: () => Promise<LocalBridgeBinary | null>
  toggleTask: (id: string) => Promise<boolean>
  watchAnime: (id: string) => Promise<boolean>
  openKazumiByAnimeId: (id: string) => Promise<boolean>
  createNote: (content: string) => Promise<boolean>
  refreshAgy: () => Promise<unknown>
  interactPet: (zone: 'head' | 'body') => Promise<boolean>
  feedPet: () => Promise<boolean>
}

export type LocalBridgeStatus = {
  running: boolean
  port: number
  error: string | null
}

const MAX_BODY_BYTES = 32 * 1024

function safeTokenEqual(supplied: string, expected: string): boolean {
  if (!supplied || !expected) return false
  const a = Buffer.from(supplied, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let total = 0
    let aborted = false

    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        aborted = true
        req.destroy()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (aborted) return
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resolve(parsed as Record<string, unknown>)
          return
        }
      } catch {
        // 非法 JSON
      }
      resolve(null)
    })
    req.on('error', () => {
      if (!aborted) resolve(null)
    })
  })
}

/**
 * 仅绑定 127.0.0.1 的轻量本地双向 HTTP Bridge，供本机第三方面板或脚本安全联动。
 * 所有非 /health 路由均校验 Authorization: Bearer <token>（timingSafeEqual）。
 */
export class ReminNoteLocalBridge {
  private server: Server | null = null
  private currentPort = 18765
  private currentToken = ''
  private running = false
  private lastError: string | null = null

  constructor(private readonly deps: LocalBridgeDeps) {}

  getStatus(): LocalBridgeStatus {
    return {
      running: this.running,
      port: this.currentPort,
      error: this.lastError
    }
  }

  async stop(): Promise<void> {
    const srv = this.server
    this.server = null
    this.running = false
    if (!srv) return
    await new Promise<void>((resolve) => {
      try {
        srv.close(() => resolve())
      } catch {
        resolve()
      }
    })
  }

  async start(port: number, token: string): Promise<LocalBridgeStatus> {
    await this.stop()
    const cleanPort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 18765
    this.currentPort = cleanPort
    this.currentToken = token.trim()
    this.lastError = null

    if (!this.currentToken) {
      this.lastError = 'Token 为空，无法启动本地联动接口'
      return this.getStatus()
    }

    const srv = createServer((req, res) => {
      void this.handleRequest(req, res).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (!res.headersSent) {
          sendJson(res, 500, { ok: false, error: msg })
        }
      })
    })

    return new Promise<LocalBridgeStatus>((resolve) => {
      const onError = (err: NodeJS.ErrnoException): void => {
        this.running = false
        this.server = null
        this.lastError =
          err.code === 'EADDRINUSE'
            ? `端口 ${cleanPort} 已被占用`
            : err.message || String(err)
        resolve(this.getStatus())
      }
      srv.once('error', onError)
      srv.listen(cleanPort, '127.0.0.1', () => {
        srv.removeListener('error', onError)
        srv.on('error', (err) => {
          this.lastError = err.message || String(err)
        })
        this.server = srv
        this.running = true
        this.lastError = null
        resolve(this.getStatus())
      })
    })
  }

  async restart(enabled: boolean, port: number, token: string): Promise<LocalBridgeStatus> {
    if (!enabled) {
      await this.stop()
      this.currentPort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 18765
      this.currentToken = token.trim()
      this.lastError = null
      return this.getStatus()
    }
    return this.start(port, token)
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const header = req.headers['authorization']
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false
    const supplied = header.slice(7).trim()
    return safeTokenEqual(supplied, this.currentToken)
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase()
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = parsedUrl.pathname

    if (method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { ok: true, app: 'ReminNote' })
      return
    }

    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' })
      return
    }

    if (method === 'GET' && pathname === '/api/snapshot') {
      sendJson(res, 200, this.deps.getSnapshot())
      return
    }

    if (method === 'GET' && pathname === '/api/poster') {
      const id = (parsedUrl.searchParams.get('id') ?? '').trim()
      if (!id) {
        sendJson(res, 400, { ok: false, error: 'missing id' })
        return
      }
      const img = await this.deps.getPoster(id)
      if (!img) {
        sendJson(res, 404, { ok: false, error: 'not found' })
        return
      }
      res.writeHead(200, {
        'Content-Type': img.contentType,
        'Content-Length': img.data.length,
        'Cache-Control': img.cacheControl ?? 'private, max-age=3600'
      })
      res.end(img.data)
      return
    }

    if (method === 'GET' && pathname === '/api/pet-avatar') {
      const img = await this.deps.getPetAvatar()
      if (!img) {
        sendJson(res, 404, { ok: false, error: 'not found' })
        return
      }
      res.writeHead(200, {
        'Content-Type': img.contentType,
        'Content-Length': img.data.length,
        'Cache-Control': img.cacheControl ?? 'private, max-age=300'
      })
      res.end(img.data)
      return
    }

    if (method !== 'POST') {
      sendJson(res, 404, { ok: false, error: 'not found' })
      return
    }

    const body = await readJsonBody(req)
    if (body === null) {
      sendJson(res, 400, { ok: false, error: 'invalid body' })
      return
    }

    if (pathname === '/api/tasks/toggle') {
      const id = typeof body['id'] === 'string' ? body['id'].trim() : ''
      if (!id) {
        sendJson(res, 400, { ok: false, error: 'missing id' })
        return
      }
      const ok = await this.deps.toggleTask(id)
      sendJson(res, ok ? 200 : 404, { ok, snapshot: ok ? this.deps.getSnapshot() : undefined })
      return
    }

    if (pathname === '/api/anime/watch') {
      const id = typeof body['id'] === 'string' ? body['id'].trim() : ''
      if (!id) {
        sendJson(res, 400, { ok: false, error: 'missing id' })
        return
      }
      const ok = await this.deps.watchAnime(id)
      sendJson(res, ok ? 200 : 404, { ok, snapshot: ok ? this.deps.getSnapshot() : undefined })
      return
    }

    if (pathname === '/api/anime/kazumi') {
      const id = typeof body['id'] === 'string' ? body['id'].trim() : ''
      if (!id) {
        sendJson(res, 400, { ok: false, error: 'missing id' })
        return
      }
      const ok = await this.deps.openKazumiByAnimeId(id)
      sendJson(res, ok ? 200 : 404, { ok })
      return
    }

    if (pathname === '/api/notes/create') {
      const content = typeof body['content'] === 'string' ? body['content'].trim() : ''
      if (!content) {
        sendJson(res, 400, { ok: false, error: 'empty content' })
        return
      }
      const ok = await this.deps.createNote(content)
      sendJson(res, 200, { ok, snapshot: this.deps.getSnapshot() })
      return
    }

    if (pathname === '/api/agy/refresh') {
      await this.deps.refreshAgy()
      sendJson(res, 200, { ok: true, snapshot: this.deps.getSnapshot() })
      return
    }

    if (pathname === '/api/pet/interact') {
      const zone = body['zone'] === 'body' ? 'body' : 'head'
      const ok = await this.deps.interactPet(zone)
      sendJson(res, 200, { ok, snapshot: this.deps.getSnapshot() })
      return
    }

    if (pathname === '/api/pet/feed') {
      const ok = await this.deps.feedPet()
      sendJson(res, 200, { ok, snapshot: this.deps.getSnapshot() })
      return
    }

    sendJson(res, 404, { ok: false, error: 'not found' })
  }
}
