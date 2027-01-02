import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendErrorLog } from '../errorLog'

describe('main/errorLog', () => {
  let tmp: string | null = null

  afterEach(() => {
    if (tmp) {
      rmSync(tmp, { recursive: true, force: true })
      tmp = null
    }
  })

  it('按需创建目录并记录错误来源与堆栈', () => {
    tmp = mkdtempSync(join(tmpdir(), 'remin-log-'))
    const logsDir = join(tmp, 'logs')
    expect(existsSync(logsDir)).toBe(false)

    appendErrorLog(logsDir, 'uncaughtException', new Error('boom-test'))
    const content = readFileSync(join(logsDir, 'error.log'), 'utf8')
    expect(content).toContain('[uncaughtException]')
    expect(content).toContain('boom-test')
  })

  it('超过 maxBytes 时自动轮转为 error.log.1 防止无限增长', () => {
    tmp = mkdtempSync(join(tmpdir(), 'remin-log-rot-'))
    const logsDir = join(tmp, 'logs')

    appendErrorLog(logsDir, 'src1', 'x'.repeat(200), 120)
    appendErrorLog(logsDir, 'src2', 'second-line', 120)

    expect(existsSync(join(logsDir, 'error.log.1'))).toBe(true)
    const rotated = readFileSync(join(logsDir, 'error.log.1'), 'utf8')
    const current = readFileSync(join(logsDir, 'error.log'), 'utf8')
    expect(rotated).toContain('[src1]')
    expect(current).toContain('[src2]')
  })
})
