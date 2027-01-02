import { createHash, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { SyncStore, isSafeAttachmentFileName, openSqlite } from './store.mjs'

const MAX_JSON_BYTES = 16 * 1024 * 1024
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_SYNC_ENTITIES = 5000
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQ = 180
const MAX_RATE_LIMIT_IPS = 2000
const DEFAULT_MAX_ATTACHMENTS_BYTES = 200 * 1024 * 1024
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': process.env.SYNC_CORS_ORIGIN || '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400'
}

function createRateLimiter(trustProxy) {
  const ipHits = new Map()
  return function checkRateLimit(req) {
    const now = Date.now()
    const rawIp = trustProxy
      ? String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
          .split(',')[0]
          .trim()
      : String(req.socket?.remoteAddress || 'unknown')
    const ip = rawIp || 'unknown'
    const entry = ipHits.get(ip)
    if (!entry || now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
      if (!entry && ipHits.size >= MAX_RATE_LIMIT_IPS) {
        for (const [k, v] of ipHits) {
          if (now - v.windowStart >= RATE_LIMIT_WINDOW_MS) ipHits.delete(k)
        }
        while (ipHits.size >= MAX_RATE_LIMIT_IPS) {
          const oldestKey = ipHits.keys().next().value
          if (oldestKey === undefined) break
          ipHits.delete(oldestKey)
        }
      }
      ipHits.set(ip, { windowStart: now, count: 1 })
      return true
    }
    entry.count += 1
    return entry.count <= RATE_LIMIT_MAX_REQ
  }
}

function verifyToken(authHeader, expectedToken) {
  if (!expectedToken) return false
  const raw = typeof authHeader === 'string' ? authHeader.trim() : ''
  if (!raw.startsWith('Bearer ')) return false
  const got = raw.slice('Bearer '.length).trim()
  if (!got) return false
  const a = createHash('sha256').update(got).digest()
  const b = createHash('sha256').update(expectedToken).digest()
  return timingSafeEqual(a, b)
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

function readRawBody(req, maxBytes) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        rejectBody(Object.assign(new Error('Payload too large'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolveBody(Buffer.concat(chunks)))
    req.on('error', rejectBody)
  })
}

function detectImageMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png'
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif'
  }
  return null
}

function calcAttachmentsBytesAndPruneOrphans(attachmentsDir, referencedSet, allowPrune) {
  let total = 0
  if (!existsSync(attachmentsDir)) return 0
  for (const name of readdirSync(attachmentsDir)) {
    const filePath = join(attachmentsDir, name)
    let st
    try {
      st = statSync(filePath)
    } catch {
      continue
    }
    if (!st.isFile()) continue
    if (allowPrune && !referencedSet.has(name)) {
      try {
        unlinkSync(filePath)
      } catch {
        // 忽略
      }
      continue
    }
    total += st.size
  }
  return total
}

export async function createSyncServer(options = {}) {
  const dataDir = resolve(options.dataDir || process.env.SYNC_DATA_DIR || './data')
  const attachmentsDir = join(dataDir, 'attachments')
  mkdirSync(attachmentsDir, { recursive: true })
  const token = String(options.token ?? process.env.SYNC_TOKEN ?? '').trim()
  if (!token || token.length < 16) {
    throw new Error('SYNC_TOKEN must be at least 16 characters')
  }
  const trustProxy = Boolean(options.trustProxy ?? process.env.SYNC_TRUST_PROXY === '1')
  const maxAttachmentsBytes = Number(
    options.maxAttachmentsBytes ?? (process.env.SYNC_MAX_ATTACHMENTS_BYTES || DEFAULT_MAX_ATTACHMENTS_BYTES)
  )
  const checkRateLimit = createRateLimiter(trustProxy)

  const dbHandle = await openSqlite(join(dataDir, 'sync.sqlite'))
  const store = new SyncStore(dbHandle)

  const server = createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
      // 兼容直接访问与带 /reminnote-sync 前缀访问
      let pathname = urlObj.pathname
      if (pathname.startsWith('/reminnote-sync/')) {
        pathname = pathname.slice('/reminnote-sync'.length)
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS)
        res.end()
        return
      }

      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, { ok: true, engine: dbHandle.engine, serverTime: Date.now() })
        return
      }

      if (!checkRateLimit(req)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests' })
        return
      }

      if (!verifyToken(req.headers.authorization, token)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' })
        return
      }

      if (req.method === 'POST' && pathname === '/api/sync') {
        const raw = await readRawBody(req, MAX_JSON_BYTES)
        const payload = JSON.parse(raw.toString('utf8') || '{}')
        const ch = payload?.changes || {}
        const totalItems =
          (Array.isArray(ch.tasks) ? ch.tasks.length : 0) +
          (Array.isArray(ch.notes) ? ch.notes.length : 0) +
          (Array.isArray(ch.anime) ? ch.anime.length : 0) +
          (Array.isArray(ch.tombstones) ? ch.tombstones.length : 0) +
          (Array.isArray(ch.settings) ? ch.settings.length : 0)
        if (totalItems > MAX_SYNC_ENTITIES) {
          sendJson(res, 413, { ok: false, error: 'Too many sync entities in single request' })
          return
        }
        const result = store.applySync(payload, Date.now())

        const presentSet = new Set(
          Array.isArray(payload.attachmentsPresent)
            ? payload.attachmentsPresent.filter(isSafeAttachmentFileName)
            : []
        )
        const referenced = store.listReferencedAttachments()
        const missingAttachments = []
        const remoteAttachments = []
        for (const name of referenced) {
          if (existsSync(join(attachmentsDir, name))) {
            remoteAttachments.push(name)
          } else {
            missingAttachments.push(name)
          }
        }
        // 也检查客户端推送过来的附件是否缺失
        for (const name of presentSet) {
          if (!existsSync(join(attachmentsDir, name)) && !missingAttachments.includes(name)) {
            missingAttachments.push(name)
          }
        }

        sendJson(res, 200, {
          ...result,
          missingAttachments,
          remoteAttachments
        })
        return
      }

      if (req.method === 'POST' && pathname === '/api/quick-action') {
        const raw = await readRawBody(req, 64 * 1024)
        const payload = JSON.parse(raw.toString('utf8') || '{}')
        const result = store.applyQuickAction(payload, Date.now())
        sendJson(res, result.ok ? 200 : 400, result)
        return
      }

      const attachMatch = /^\/api\/attachments\/([^/]+)$/.exec(pathname)
      if (attachMatch) {
        let fileName = ''
        try {
          fileName = decodeURIComponent(attachMatch[1])
        } catch {
          sendJson(res, 400, { ok: false, error: 'Malformed attachment URI' })
          return
        }
        if (!isSafeAttachmentFileName(fileName)) {
          sendJson(res, 400, { ok: false, error: 'Invalid attachment name' })
          return
        }
        const targetPath = join(attachmentsDir, fileName)

        if (req.method === 'PUT') {
          const raw = await readRawBody(req, MAX_IMAGE_BYTES)
          if (raw.length === 0 || !detectImageMime(raw)) {
            sendJson(res, 400, { ok: false, error: 'Invalid image binary' })
            return
          }
          const existingSize = existsSync(targetPath) ? statSync(targetPath).size : 0
          const refSet = new Set(store.listReferencedAttachments())
          let curBytes = calcAttachmentsBytesAndPruneOrphans(attachmentsDir, refSet, false)
          if (curBytes - existingSize + raw.length > maxAttachmentsBytes) {
            curBytes = calcAttachmentsBytesAndPruneOrphans(attachmentsDir, refSet, true)
            const stillExisting = existsSync(targetPath) ? statSync(targetPath).size : 0
            if (curBytes - stillExisting + raw.length > maxAttachmentsBytes) {
              sendJson(res, 507, { ok: false, error: 'Attachment storage quota exceeded' })
              return
            }
          }
          const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`
          writeFileSync(tmpPath, raw)
          renameSync(tmpPath, targetPath)
          sendJson(res, 200, { ok: true, fileName, size: raw.length })
          return
        }

        if (req.method === 'GET') {
          if (!existsSync(targetPath)) {
            sendJson(res, 404, { ok: false, error: 'Not found' })
            return
          }
          const buf = readFileSync(targetPath)
          const mime = detectImageMime(buf)
          if (!mime) {
            sendJson(res, 400, { ok: false, error: 'Invalid stored image' })
            return
          }
          res.writeHead(200, {
            ...CORS_HEADERS,
            'Content-Type': mime,
            'X-Content-Type-Options': 'nosniff',
            'Content-Length': buf.length,
            'Cache-Control': 'private, max-age=31536000, immutable'
          })
          res.end(buf)
          return
        }
      }

      sendJson(res, 404, { ok: false, error: 'Not found' })
    } catch (err) {
      const code = err?.statusCode || (err instanceof SyntaxError ? 400 : 500)
      sendJson(res, code, { ok: false, error: err instanceof Error ? err.message : 'Internal error' })
    }
  })

  return {
    server,
    store,
    engine: dbHandle.engine,
    close: () =>
      new Promise((resolveClose) => {
        server.close(() => {
          dbHandle.close()
          resolveClose()
        })
      })
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
if (isMain) {
  const host = process.env.SYNC_HOST || '127.0.0.1'
  const port = Number(process.env.SYNC_PORT || 18770)
  createSyncServer()
    .then(({ server, engine }) => {
      server.listen(port, host, () => {
        console.log(`[reminnote-sync] listening on http://${host}:${port} (engine=${engine})`)
      })
    })
    .catch((err) => {
      console.error('[reminnote-sync] failed to start:', err)
      process.exit(1)
    })
}
