import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAllPetSkins, resolveSafeSkinFilePath, validateSkinManifest } from '../petSkins'

describe('main/petSkins', () => {
  let tmp: string | null = null

  afterEach(() => {
    if (tmp) {
      rmSync(tmp, { recursive: true, force: true })
      tmp = null
    }
  })

  it('内置全部 7 款 AI 娘皮肤包（第一+第二梯队）均校验通过且含完整状态与台词', () => {
    const builtinDir = resolve(__dirname, '../../../resources/pets')
    const userDir = mkdtempSync(join(tmpdir(), 'remin-pets-empty-'))
    tmp = userDir

    const skins = loadAllPetSkins(builtinDir, userDir)
    const expectedIds = ['dafeiyu', 'hajimi', 'claude', 'longniang', 'glm', 'kimi', 'qwen']
    const ids = skins.map((s) => s.summary.id)
    expect(ids).toEqual(expect.arrayContaining(expectedIds))
    for (const id of expectedIds) {
      const s = skins.find((item) => item.summary.id === id)
      expect(s?.summary.states.idle?.url).toContain(`remin-asset://pet-builtin/${id}/`)
      expect(s?.summary.states.eat).toBeDefined()
      expect(s?.summary.states.peek_left).toBeDefined()
      expect(s?.summary.states.peek_right).toBeDefined()
      expect(s?.dialogue.tapHead?.length).toBeGreaterThan(0)
    }
  })

  it('正确识别包含 sheet 跑步动画的皮肤包', () => {
    tmp = mkdtempSync(join(tmpdir(), 'remin-pets-sheet-'))
    const dir = join(tmp, 'runner')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'idle.png'), 'png')
    writeFileSync(join(dir, 'walk.png'), 'png')
    const manifest = validateSkinManifest(
      {
        id: 'runner',
        name: 'Runner',
        states: {
          idle: { type: 'image', file: 'idle.png' },
          walk: { type: 'sheet', file: 'walk.png', frames: 8, fps: 10 }
        }
      },
      dir,
      'user'
    )
    expect(manifest?.states.walk).toEqual({
      type: 'sheet',
      file: 'walk.png',
      frames: 8,
      fps: 10,
      url: 'remin-asset://pet-user/runner/walk.png'
    })
  })

  it('拒绝非法 skinId 与路径穿越文件，允许缺失非核心帧降级', () => {
    tmp = mkdtempSync(join(tmpdir(), 'remin-pets-sec-'))
    const badDir = join(tmp, 'bad')
    mkdirSync(badDir, { recursive: true })
    writeFileSync(join(badDir, 'idle.png'), 'png')

    expect(resolveSafeSkinFilePath(badDir, '../secret.png')).toBeNull()
    expect(resolveSafeSkinFilePath(badDir, 'C:\\Windows\\win.ini')).toBeNull()
    expect(
      validateSkinManifest(
        { id: '../evil', name: 'Bad', states: { idle: { type: 'image', file: 'idle.png' } } },
        badDir
      )
    ).toBeNull()

    const validMinimal = validateSkinManifest(
      {
        id: 'mini_pet',
        name: 'Mini',
        states: {
          idle: { type: 'image', file: 'idle.png' },
          eat: { type: 'image', file: 'missing.png' }
        }
      },
      badDir,
      'user'
    )
    expect(validMinimal).not.toBeNull()
    expect(validMinimal?.states.idle?.url).toBe('remin-asset://pet-user/mini_pet/idle.png')
    expect(validMinimal?.states.eat).toBeUndefined()
  })
})
