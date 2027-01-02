import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configurePublicEndpoints, resetPublicEndpoints } from '../../shared/endpoints'
import {
  buildScheduleMapFromRawBangumiData,
  extractIsoFromBangumiDataItem,
  getBangumiScheduleMap,
  lookupAnimeScheduleSlot,
  parseBroadcastIsoToLocalSlot,
  resetBangumiDataCacheForTest,
  setBangumiDataFetcher
} from '../bangumiData'

const TEST_SCHEDULE_PROXY = 'https://proxy.example.com/bgm-api/schedule-map'
const defaultFetch = globalThis.fetch

afterEach(() => {
  setBangumiDataFetcher((url, init) => defaultFetch(url, init))
  resetBangumiDataCacheForTest()
  resetPublicEndpoints()
  vi.restoreAllMocks()
})

describe('bangumiData helpers', () => {
  it('优先提取 broadcast 重复规则中的时间，其次回退 begin，拒绝无时刻或非法值', () => {
    expect(
      extractIsoFromBangumiDataItem({
        begin: '2026-07-01T13:00:00.000Z',
        broadcast: 'R/2026-07-02T14:30:00.000Z/P7D'
      })
    ).toBe('2026-07-02T14:30:00.000Z')

    expect(
      extractIsoFromBangumiDataItem({
        begin: '2026-07-01T13:00:00.000Z'
      })
    ).toBe('2026-07-01T13:00:00.000Z')

    expect(extractIsoFromBangumiDataItem({ begin: '2026-07-01' })).toBeNull()
    expect(extractIsoFromBangumiDataItem({ begin: 'not-a-date' })).toBeNull()
  })

  it('构建映射时仅收录包含 bangumi site ID 且有合法时刻的条目', () => {
    const map = buildScheduleMapFromRawBangumiData({
      items: [
        {
          begin: '2026-07-09T14:56:00.000Z',
          broadcast: 'R/2026-07-09T14:56:00.000Z/P7D',
          sites: [{ site: 'bilibili', id: '123' }, { site: 'bangumi', id: '571784' }]
        },
        {
          begin: '2026-07-09T15:00:00.000Z',
          sites: [{ site: 'bilibili', id: '456' }]
        },
        {
          begin: '2026-07-09',
          sites: [{ site: 'bangumi', id: '999' }]
        }
      ]
    })
    expect(map).toEqual({ '571784': '2026-07-09T14:56:00.000Z' })
  })

  it('按本地时区正确转换 weekday 与 HH:mm', () => {
    const iso = '2026-07-09T14:56:00.000Z'
    const d = new Date(iso)
    const expected = {
      weekday: d.getDay(),
      airTime: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    }
    expect(parseBroadcastIsoToLocalSlot(iso)).toEqual(expected)
    expect(lookupAnimeScheduleSlot({ '571784': iso }, 571784)).toEqual(expected)
    expect(lookupAnimeScheduleSlot({ '571784': iso }, 12345)).toBeNull()
  })
})

describe('getBangumiScheduleMap', () => {
  it('优先命中精简接口并写入磁盘缓存', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'reminnote-bgmdata-'))
    const cacheFile = join(dir, 'cache.json')
    configurePublicEndpoints({ bangumiScheduleMapUrl: TEST_SCHEDULE_PROXY })
    try {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          updatedAt: Date.now(),
          count: 1,
          map: { '571784': '2026-07-09T14:56:00.000Z' }
        })
      } as unknown as Response)
      setBangumiDataFetcher(mockFetch)

      const map = await getBangumiScheduleMap({ cacheFilePath: cacheFile })
      expect(map).toEqual({ '571784': '2026-07-09T14:56:00.000Z' })
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockFetch.mock.calls[0][0]).toBe(TEST_SCHEDULE_PROXY)

      const disk = JSON.parse(readFileSync(cacheFile, 'utf8')) as { map: Record<string, string> }
      expect(disk.map['571784']).toBe('2026-07-09T14:56:00.000Z')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('精简接口失败时回退到原始 bangumi-data CDN', async () => {
    configurePublicEndpoints({ bangumiScheduleMapUrl: TEST_SCHEDULE_PROXY })
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url === TEST_SCHEDULE_PROXY) {
        throw new Error('proxy down')
      }
      return {
        ok: true,
        json: async () => ({
          items: [
            {
              begin: '2027-01-18T15:00:00.000Z',
              broadcast: 'R/2027-01-18T15:00:00.000Z/P7D',
              sites: [{ site: 'bangumi', id: '616760' }]
            }
          ]
        })
      } as unknown as Response
    })
    setBangumiDataFetcher(mockFetch)

    const map = await getBangumiScheduleMap({ forceRefresh: true })
    expect(map).toEqual({ '616760': '2027-01-18T15:00:00.000Z' })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('磁盘缓存未过期时直接复用不发网络请求', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'reminnote-bgmdata-'))
    const cacheFile = join(dir, 'cache.json')
    try {
      writeFileSync(
        cacheFile,
        JSON.stringify({
          updatedAt: Date.now(),
          map: { '400602': '2023-09-29T14:00:00.000Z' }
        }),
        'utf8'
      )
      const mockFetch = vi.fn()
      setBangumiDataFetcher(mockFetch)

      const map = await getBangumiScheduleMap({ cacheFilePath: cacheFile })
      expect(map).toEqual({ '400602': '2023-09-29T14:00:00.000Z' })
      expect(mockFetch).not.toHaveBeenCalled()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
