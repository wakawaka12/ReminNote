import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ReminNoteCloudSync } from '../cloudSync'
import { ReminNoteDb } from '../db'
// @ts-expect-error ESM JS sync-server used directly for integration testing
import { createSyncServer } from '../../../sync-server/src/server.mjs'

const TOKEN = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'
const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex'
)

describe('ReminNoteCloudSync integration', () => {
  it('syncs tasks, attachments, anime tombstones, and settings via sync-server', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'rn-csync-'))
    const serverDir = join(tmp, 'server')
    const dirA = join(tmp, 'pc-a')
    const dirB = join(tmp, 'pc-b')
    const attachA = join(dirA, 'attachments')
    const attachB = join(dirB, 'attachments')
    mkdirSync(attachA, { recursive: true })
    mkdirSync(attachB, { recursive: true })

    const srv = await createSyncServer({ dataDir: serverDir, token: TOKEN })
    await new Promise<void>((r) => srv.server.listen(0, '127.0.0.1', () => r()))
    const { port } = srv.server.address()
    const serverUrl = `http://127.0.0.1:${port}`

    const dbA = new ReminNoteDb(join(dirA, 'reminnote.sqlite'))
    const dbB = new ReminNoteDb(join(dirB, 'reminnote.sqlite'))
    const syncA = new ReminNoteCloudSync({ db: dbA, attachmentsDir: attachA })
    const syncB = new ReminNoteCloudSync({ db: dbB, attachmentsDir: attachB })

    try {
      const now = Date.now()
      writeFileSync(join(attachA, 'task-pic.png'), MINI_PNG)
      const task = dbA.createTask(
        {
          title: '吃甘氨酸镁',
          kind: 'time',
          workDate: '2027-01-02',
          startTime: '01:00',
          repeatRule: 'daily',
          imagePath: 'task-pic.png'
        },
        now
      )
      const anime = dbA.upsertAnimeFromBangumi(
        {
          bgmSubjectId: 400602,
          title: '葬送的芙莉莲',
          weekday: 5,
          totalEp: 28,
          currentEp: 12,
          watchedEp: 8
        },
        now
      )
      dbA.setSetting('allDayReminderIntervalHours', '2', now)
      dbA.setSetting('petSkinId', 'should-not-sync', now)

      const resA1 = await syncA.syncNow({
        enabled: true,
        mode: 'server',
        serverUrl,
        token: TOKEN,
        deviceId: 'pc-a'
      })
      expect(resA1.ok).toBe(true)

      const resB1 = await syncB.syncNow({
        enabled: true,
        mode: 'server',
        serverUrl,
        token: TOKEN,
        deviceId: 'pc-b'
      })
      expect(resB1.ok).toBe(true)
      expect(resB1.changedTasks).toBe(true)
      expect(resB1.changedAnime).toBe(true)
      expect(resB1.changedSettings).toBe(true)

      expect(dbB.getTaskById(task.id)?.title).toBe('吃甘氨酸镁')
      expect(existsSync(join(attachB, 'task-pic.png'))).toBe(true)
      expect(readFileSync(join(attachB, 'task-pic.png')).equals(MINI_PNG)).toBe(true)
      expect(dbB.getSettings()['allDayReminderIntervalHours']).toBe('2')
      expect(dbB.getSettings()['petSkinId']).toBeUndefined()

      dbB.deleteAnime(anime.id, now + 5000)
      expect(
        (
          await syncB.syncNow({
            enabled: true,
            mode: 'server',
            serverUrl,
            token: TOKEN,
            deviceId: 'pc-b'
          })
        ).ok
      ).toBe(true)

      const resA2 = await syncA.syncNow({
        enabled: true,
        mode: 'server',
        serverUrl,
        token: TOKEN,
        deviceId: 'pc-a'
      })
      expect(resA2.ok).toBe(true)
      expect(resA2.changedAnime).toBe(true)
      expect(dbA.getAnimeById(anime.id)).toBeNull()
    } finally {
      dbA.close()
      dbB.close()
      await srv.close()
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('syncs tasks, attachments, and tombstones via WebDAV (no self-hosted server)', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'rn-dav-'))
    const dirA = join(tmp, 'pc-a')
    const dirB = join(tmp, 'pc-b')
    const attachA = join(dirA, 'attachments')
    const attachB = join(dirB, 'attachments')
    mkdirSync(attachA, { recursive: true })
    mkdirSync(attachB, { recursive: true })

    // 内存模拟 WebDAV 服务（MKCOL / GET / PUT + Basic Auth）
    const store = new Map<string, Buffer>()
    const expectedAuth = `Basic ${Buffer.from('demo:secret').toString('base64')}`
    const davServer = createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401)
        res.end('Unauthorized')
        return
      }
      const key = (req.url || '/').replace(/^\/+/, '')
      if (req.method === 'MKCOL') {
        res.writeHead(201)
        res.end()
        return
      }
      if (req.method === 'GET') {
        const buf = store.get(key)
        if (!buf) {
          res.writeHead(404)
          res.end()
          return
        }
        res.writeHead(200)
        res.end(buf)
        return
      }
      if (req.method === 'PUT') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', () => {
          store.set(key, Buffer.concat(chunks))
          res.writeHead(201)
          res.end()
        })
        return
      }
      res.writeHead(405)
      res.end()
    })
    await new Promise<void>((r) => davServer.listen(0, '127.0.0.1', () => r()))
    const { port } = davServer.address() as { port: number }
    const webdavUrl = `http://127.0.0.1:${port}/dav/ReminNote`

    const dbA = new ReminNoteDb(join(dirA, 'reminnote.sqlite'))
    const dbB = new ReminNoteDb(join(dirB, 'reminnote.sqlite'))
    const syncA = new ReminNoteCloudSync({ db: dbA, attachmentsDir: attachA })
    const syncB = new ReminNoteCloudSync({ db: dbB, attachmentsDir: attachB })

    try {
      const now = Date.now()
      writeFileSync(join(attachA, 'dav-pic.png'), MINI_PNG)
      const task = dbA.createTask(
        {
          title: 'WebDAV 同步任务',
          kind: 'anytime',
          workDate: '2027-01-03',
          imagePath: 'dav-pic.png'
        },
        now
      )
      const anime = dbA.upsertAnimeFromBangumi(
        { bgmSubjectId: 123, title: '测试番剧', weekday: 3, totalEp: 12 },
        now
      )

      const cfg = {
        enabled: true,
        mode: 'webdav' as const,
        serverUrl: '',
        token: '',
        webdavUrl,
        webdavUsername: 'demo',
        webdavPassword: 'secret',
        deviceId: 'dav-dev'
      }

      expect((await syncA.syncNow(cfg)).ok).toBe(true)
      expect((await syncB.syncNow(cfg)).ok).toBe(true)
      expect(dbB.getTaskById(task.id)?.title).toBe('WebDAV 同步任务')
      expect(readFileSync(join(attachB, 'dav-pic.png')).equals(MINI_PNG)).toBe(true)

      dbB.deleteAnime(anime.id, now + 5000)
      expect((await syncB.syncNow(cfg)).ok).toBe(true)
      expect((await syncA.syncNow(cfg)).ok).toBe(true)
      expect(dbA.getAnimeById(anime.id)).toBeNull()
    } finally {
      dbA.close()
      dbB.close()
      await new Promise<void>((r) => davServer.close(() => r()))
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
