import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSyncServer } from '../src/server.mjs'
import { openSqlite } from '../src/store.mjs'

const TEST_TOKEN = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex'
)

test('sync-server end-to-end: auth, sync LWW, tombstone, quick-action, attachments', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rn-sync-test-'))
  const ctx = await createSyncServer({ dataDir: dir, token: TEST_TOKEN })
  await new Promise((r) => ctx.server.listen(0, '127.0.0.1', r))
  const { port } = ctx.server.address()
  const base = `http://127.0.0.1:${port}`
  const headers = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    'Content-Type': 'application/json'
  }

  t.after(async () => {
    await ctx.close()
    rmSync(dir, { recursive: true, force: true })
  })

  // CORS 预检（兼容 WebView 跨域同步）
  const preflight = await fetch(`${base}/api/sync`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type'
    }
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*')

  // 健康检查免鉴权
  const health = await fetch(`${base}/health`)
  assert.equal(health.status, 200)
  assert.equal(health.headers.get('access-control-allow-origin'), '*')
  assert.equal((await health.json()).ok, true)

  // 无 Token 拒绝 401
  const unauth = await fetch(`${base}/api/sync`, { method: 'POST', body: '{}' })
  assert.equal(unauth.status, 401)

  // PC 推送任务（带附件引用）、闪念、番剧、设置
  const now = Date.now()
  const pushRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'pc-1',
      cursor: 0,
      attachmentsPresent: ['img-test.png'],
      changes: {
        tasks: [
          {
            id: 't-1',
            title: '吃维生素',
            kind: 'time',
            workDate: '2027-01-03',
            startTime: '12:30',
            endTime: null,
            repeatRule: 'daily',
            urgent: false,
            imagePath: 'img-test.png',
            status: 'open',
            sourceNoteId: null,
            createdAt: now,
            updatedAt: now,
            completedAt: null
          }
        ],
        notes: [
          {
            id: 'n-1',
            content: '买电解质',
            url: null,
            imagePath: null,
            status: 'active',
            archivedMdPath: null,
            promotedTaskId: null,
            createdAt: now,
            updatedAt: now
          }
        ],
        anime: [
          {
            id: 'bgm-400602',
            bgmSubjectId: 400602,
            title: '芙莉莲',
            posterKey: 'frieren',
            posterUrl: null,
            mode: 'airing',
            collectionStatus: 'watching',
            airDate: '2023-09-29',
            weekday: 5,
            airTime: '23:00',
            subOffsetMin: 60,
            currentEp: 10,
            watchedEp: 5,
            totalEp: 28,
            score: 8.8,
            rank: 20,
            userRate: null,
            pinned: false,
            updatedAt: now
          }
        ],
        tombstones: [],
        settings: [
          { key: 'dayBoundaryHour', value: '4', updatedAt: now },
          { key: 'petSkinId', value: 'should-ignore', updatedAt: now }
        ]
      }
    })
  })
  assert.equal(pushRes.status, 200)
  const pushData = await pushRes.json()
  assert.ok(pushData.cursor > 0)
  assert.deepEqual(pushData.missingAttachments, ['img-test.png'])
  assert.equal(pushData.changes.settings.length, 1)
  assert.equal(pushData.changes.settings[0].key, 'dayBoundaryHour')

  // 上传并下载附件
  const putImg = await fetch(`${base}/api/attachments/img-test.png`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    body: MINI_PNG
  })
  assert.equal(putImg.status, 200)
  const getImg = await fetch(`${base}/api/attachments/img-test.png`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` }
  })
  assert.equal(getImg.status, 200)
  assert.equal(getImg.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await getImg.arrayBuffer()), MINI_PNG)

  // 非法路径穿越拒绝 400
  const badImg = await fetch(`${base}/api/attachments/..%2Fsecret`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` }
  })
  assert.equal(badImg.status, 400)

  // 模拟 Android 通知栏静默打卡（重复任务应自动生成次日任务）
  const qaRes = await fetch(`${base}/api/quick-action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'complete_task', taskId: 't-1' })
  })
  assert.equal(qaRes.status, 200)
  assert.equal((await qaRes.json()).ok, true)

  // 模拟 Android 通知栏静默「今日静默」直推
  const muteRes = await fetch(`${base}/api/quick-action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'mute_allday', workDate: '2027-01-03' })
  })
  assert.equal(muteRes.status, 200)
  assert.equal((await muteRes.json()).ok, true)

  // PC 再次增量拉取，应拿到已完成的 t-1、自动生成的 2027-01-04 重复任务，以及同步回来的 allDayMutedWorkDate
  const pullRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'pc-1',
      cursor: pushData.cursor,
      changes: { tasks: [], notes: [], anime: [], tombstones: [], settings: [] }
    })
  })
  const pullData = await pullRes.json()
  assert.ok(pullData.changes.tasks.some((t) => t.id === 't-1' && t.status === 'done'))
  assert.ok(pullData.changes.tasks.some((t) => t.workDate === '2027-01-04' && t.status === 'open'))
  assert.ok(
    pullData.changes.settings.some(
      (s) => s.key === 'allDayMutedWorkDate' && s.value === '2027-01-03'
    )
  )

  // 删除墓碑防复活
  const delTime = Date.now() + 5000
  const tombRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'mobile-1',
      cursor: pullData.cursor,
      changes: {
        tasks: [],
        notes: [],
        anime: [],
        tombstones: [{ entityType: 'anime', entityId: 'bgm-400602', deletedAt: delTime }],
        settings: []
      }
    })
  })
  const tombData = await tombRes.json()
  const reviveRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'pc-1',
      cursor: tombData.cursor,
      changes: {
        tasks: [],
        notes: [],
        anime: [{ id: 'bgm-400602', bgmSubjectId: 400602, title: '旧复活', updatedAt: delTime - 100 }],
        tombstones: [],
        settings: []
      }
    })
  })
  const reviveData = await reviveRes.json()
  assert.equal(reviveData.changes.anime.length, 0)
})

test('sync-server security: bangumiToken stripped, malformed URI 400, future timestamp clamped, quota 507, trustProxy=false', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rn-sync-sec-'))
  const ctx = await createSyncServer({
    dataDir: dir,
    token: TEST_TOKEN,
    trustProxy: false,
    maxAttachmentsBytes: MINI_PNG.length + 10
  })
  await new Promise((r) => ctx.server.listen(0, '127.0.0.1', r))
  const { port } = ctx.server.address()
  const base = `http://127.0.0.1:${port}`
  const headers = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    'Content-Type': 'application/json',
    'X-Forwarded-For': '203.0.113.9'
  }
  t.after(async () => {
    await ctx.close()
    rmSync(dir, { recursive: true, force: true })
  })

  // 非法编码 URI 返回 400 而非 500
  const badUri = await fetch(`${base}/api/attachments/%E0%A4%A`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` }
  })
  assert.equal(badUri.status, 400)

  // bangumiToken 被拒绝进入跨端同步；超前时间戳被钳位
  const farFuture = Date.now() + 365 * 24 * 3600 * 1000
  const syncRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'sec-dev',
      cursor: 0,
      changes: {
        tasks: [
          {
            id: 't-future',
            title: '时钟攻击',
            kind: 'anytime',
            workDate: '2027-01-03',
            status: 'open',
            createdAt: farFuture,
            updatedAt: farFuture
          }
        ],
        notes: [],
        anime: [],
        tombstones: [],
        settings: [{ key: 'bangumiToken', value: 'secret-should-not-sync', updatedAt: Date.now() }]
      }
    })
  })
  assert.equal(syncRes.status, 200)
  const syncData = await syncRes.json()
  assert.equal(syncData.changes.settings.some((s) => s.key === 'bangumiToken'), false)
  const clamped = syncData.changes.tasks.find((t) => t.id === 't-future')
  assert.ok(clamped && clamped.updatedAt <= Date.now() + 6 * 60_000)

  // 配额上限测试：第 1 张孤儿 PNG 成功，第 2 张触发孤儿清理后仍可写入，或引用满后返回 507
  const put1 = await fetch(`${base}/api/attachments/orphan.png`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    body: MINI_PNG
  })
  assert.equal(put1.status, 200)

  const refTaskRes = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      deviceId: 'sec-dev',
      cursor: syncData.cursor,
      changes: {
        tasks: [
          {
            id: 't-ref',
            title: '引用附件',
            kind: 'anytime',
            workDate: '2027-01-03',
            imagePath: 'keep.png',
            status: 'open',
            createdAt: Date.now(),
            updatedAt: Date.now()
          }
        ],
        notes: [],
        anime: [],
        tombstones: [],
        settings: []
      }
    })
  })
  assert.equal(refTaskRes.status, 200)

  // 上传 keep.png：会自动清理未引用的 orphan.png 后腾出空间成功
  const putKeep = await fetch(`${base}/api/attachments/keep.png`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    body: MINI_PNG
  })
  assert.equal(putKeep.status, 200)

  // 再上传超额新图（keep.png 已被引用不能删）-> 507
  const putOver = await fetch(`${base}/api/attachments/over.png`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    body: MINI_PNG
  })
  assert.equal(putOver.status, 507)
})

test('sync-server legacy SQLite schema auto-migrates missing columns', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rn-sync-legacy-'))
  const dbPath = join(dir, 'sync.sqlite')
  const legacyDb = await openSqlite(dbPath)
  legacyDb.exec(`
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      work_date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      repeat_rule TEXT NOT NULL DEFAULT 'none',
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      server_seq INTEGER NOT NULL
    );
    CREATE TABLE notes (
      id TEXT PRIMARY KEY,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      server_seq INTEGER NOT NULL
    );
    CREATE TABLE anime_subscriptions (
      id TEXT PRIMARY KEY,
      bgm_subject_id INTEGER,
      title TEXT NOT NULL,
      poster_key TEXT NOT NULL DEFAULT 'frieren',
      mode TEXT NOT NULL DEFAULT 'airing',
      weekday INTEGER NOT NULL DEFAULT 5,
      air_time TEXT NOT NULL DEFAULT '23:00',
      sub_offset_min INTEGER NOT NULL DEFAULT 60,
      current_ep INTEGER NOT NULL DEFAULT 0,
      watched_ep INTEGER NOT NULL DEFAULT 0,
      total_ep INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      server_seq INTEGER NOT NULL
    );
  `)
  legacyDb.close()

  const ctx = await createSyncServer({ dataDir: dir, token: TEST_TOKEN })
  await new Promise((r) => ctx.server.listen(0, '127.0.0.1', r))
  const { port } = ctx.server.address()
  const base = `http://127.0.0.1:${port}`
  t.after(async () => {
    await ctx.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const res = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      deviceId: 'legacy-pc',
      cursor: 0,
      changes: {
        tasks: [
          {
            id: 'legacy-t1',
            title: '迁移验证',
            kind: 'time',
            workDate: '2027-01-03',
            startTime: '10:00',
            urgent: true,
            status: 'open',
            createdAt: 1000,
            updatedAt: 1000
          }
        ],
        notes: [],
        anime: [],
        tombstones: [],
        settings: [{ key: 'allDayMutedWorkDate', value: '2027-01-03', updatedAt: 1000 }]
      }
    })
  })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(data.changes.tasks.some((t) => t.id === 'legacy-t1' && t.urgent === true))
  assert.ok(
    data.changes.settings.some(
      (s) => s.key === 'allDayMutedWorkDate' && s.value === '2027-01-03'
    )
  )
})
