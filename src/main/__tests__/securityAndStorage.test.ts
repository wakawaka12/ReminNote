import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDailyBackup } from '../backup'
import { ReminNoteDb } from '../db'
import { ReminNoteLocalBridge } from '../localBridge'
import { resolveDataPaths, type DataPaths } from '../paths'
import { exportNoteToMarkdown, saveAttachmentPng } from '../storage'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])

describe('security, storage, backup, and localBridge', () => {
  let root: string
  let paths: DataPaths

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rn-sec-test-'))
    paths = resolveDataPaths(root)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('saveAttachmentPng 按真实魔数确定扩展名并拒绝伪造二进制', () => {
    const pngName = saveAttachmentPng(paths.attachmentsDir, PNG_BYTES)
    expect(pngName.endsWith('.png')).toBe(true)

    const jpgName = saveAttachmentPng(paths.attachmentsDir, JPG_BYTES)
    expect(jpgName.endsWith('.jpg')).toBe(true)

    expect(() =>
      saveAttachmentPng(paths.attachmentsDir, Buffer.from('<html>evil</html>'))
    ).toThrow()
  })

  it('exportNoteToMarkdown 过滤 javascript: 等非 http/https 链接', () => {
    const mdName = exportNoteToMarkdown(
      {
        id: 'note-xss',
        content: '测试闪念',
        url: 'javascript:alert(1)',
        imagePath: null,
        status: 'active',
        archivedMdPath: null,
        promotedTaskId: null,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      paths
    )
    const content = readFileSync(join(paths.notesDir, mdName), 'utf8')
    expect(content).not.toContain('[相关链接](javascript:')
  })

  it('runDailyBackup 原子生成备份并清理残留 .tmp 文件', () => {
    const db = new ReminNoteDb(paths.dbPath)
    const staleTmp = join(paths.backupsDir, 'reminnote-2026-01-01.sqlite.123.tmp')
    writeFileSync(staleTmp, 'stale')
    expect(existsSync(staleTmp)).toBe(true)

    const info = runDailyBackup(db, paths.backupsDir, new Date('2027-01-03T12:00:00'), 14, true)
    expect(info.count).toBe(1)
    expect(existsSync(staleTmp)).toBe(false)
    db.close()
  })

  it('ReminNoteLocalBridge 强制 Bearer Token 鉴权', async () => {
    const bridge = new ReminNoteLocalBridge({
      getSnapshot: () => ({ ok: true }),
      getPoster: async () => null,
      getPetAvatar: async () => null,
      toggleTask: async () => true,
      watchAnime: async () => true,
      openKazumiByAnimeId: async () => true,
      createNote: async () => true,
      refreshAgy: async () => ({}),
      interactPet: async () => true,
      feedPet: async () => true
    })
    const testPort = 18991
    const token = 'test-bridge-token-abcdef'
    const status = await bridge.start(testPort, token)
    try {
      expect(status.running).toBe(true)
      const unauth = await fetch(`http://127.0.0.1:${testPort}/api/snapshot`)
      expect(unauth.status).toBe(401)
      const authed = await fetch(`http://127.0.0.1:${testPort}/api/snapshot`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      expect(authed.status).toBe(200)
    } finally {
      await bridge.stop()
    }
  })
})
