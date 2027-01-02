import { afterEach, describe, expect, it, vi } from 'vitest'
import { configurePublicEndpoints, resetPublicEndpoints } from '../../shared/endpoints'
import {
  BGM_WEB_OFFICIAL_BASE,
  fetchCalendar,
  fetchUserCollections,
  normalizeBangumiWebPath,
  resolveBangumiWebUrl,
  searchSubjects,
  setBangumiFetcher
} from '../bangumi'

const TEST_WEB_PROXY = 'https://proxy.example.com/bgm'
const defaultFetch = globalThis.fetch

afterEach(() => {
  setBangumiFetcher((url, init) => defaultFetch(url, init))
  resetPublicEndpoints()
  vi.restoreAllMocks()
})

describe('normalizeBangumiWebPath', () => {
  it('空值与合法站内路径', () => {
    expect(normalizeBangumiWebPath()).toBe('/')
    expect(normalizeBangumiWebPath('   ')).toBe('/')
    expect(normalizeBangumiWebPath('/subject/400602')).toBe('/subject/400602')
    expect(normalizeBangumiWebPath('subject/400602')).toBe('/subject/400602')
  })

  it('拦截完整 URL 并折叠协议相对路径', () => {
    expect(normalizeBangumiWebPath('https://evil.example/foo')).toBe('/')
    expect(normalizeBangumiWebPath('javascript:alert(1)')).toBe('/')
    expect(normalizeBangumiWebPath('//evil.example/foo')).toBe('/evil.example/foo')
    expect(normalizeBangumiWebPath('///')).toBe('/')
  })
})

describe('resolveBangumiWebUrl', () => {
  it('官方返回 200 时优先走官方地址', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined)
    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      body: { cancel }
    } as unknown as Response)
    setBangumiFetcher(mockFetch)

    const result = await resolveBangumiWebUrl('/subject/400602', 500)
    expect(result).toEqual({
      url: `${BGM_WEB_OFFICIAL_BASE}/subject/400602`,
      viaProxy: false
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('官方请求抛错或超时时回退可选反代（未配置则保持官方地址）', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('timeout'))
    setBangumiFetcher(mockFetch)

    expect(await resolveBangumiWebUrl('/subject/400602', 500)).toEqual({
      url: `${BGM_WEB_OFFICIAL_BASE}/subject/400602`,
      viaProxy: false
    })

    configurePublicEndpoints({ bangumiWebProxyBase: TEST_WEB_PROXY })
    const result = await resolveBangumiWebUrl('/subject/400602', 500)
    expect(result).toEqual({
      url: `${TEST_WEB_PROXY}/subject/400602`,
      viaProxy: true
    })
  })

  it('官方返回 5xx 时回退可选反代', async () => {
    configurePublicEndpoints({ bangumiWebProxyBase: TEST_WEB_PROXY })
    const cancel = vi.fn().mockResolvedValue(undefined)
    const mockFetch = vi.fn().mockResolvedValue({
      status: 502,
      body: { cancel }
    } as unknown as Response)
    setBangumiFetcher(mockFetch)

    const result = await resolveBangumiWebUrl('/anime/list/1055472/do', 500)
    expect(result).toEqual({
      url: `${TEST_WEB_PROXY}/anime/list/1055472/do`,
      viaProxy: true
    })
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})

describe('Bangumi score & userRate parsing', () => {
  it('正确解析 /calendar、/v0/search/subjects 与 /collections 中的评分字段', async () => {
    const mockFetch = vi.fn(async (input: string) => {
      if (input.includes('/calendar')) {
        return new Response(
          JSON.stringify([
            {
              weekday: { id: 5 },
              items: [
                {
                  id: 1,
                  name: 'Test Cal',
                  name_cn: '放送测试',
                  rank: 456,
                  rating: { score: 8.64 }
                }
              ]
            }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      if (input.includes('/v0/search/subjects')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 2,
                name_cn: '搜索测试',
                rating: { score: 9.1, rank: 12 },
                eps: 12
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(
        JSON.stringify({
          total: 2,
          data: [
            {
              subject_id: 10,
              ep_status: 3,
              rate: 8,
              subject: { name_cn: '已打分', score: 7.5, rank: 888, eps: 12 }
            },
            {
              subject_id: 11,
              ep_status: 0,
              rate: 0,
              subject: { name_cn: '未打分', score: 0, eps: 12 }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })
    setBangumiFetcher(mockFetch)

    const cal = await fetchCalendar()
    expect(cal[0].score).toBe(8.6)
    expect(cal[0].rank).toBe(456)

    const search = await searchSubjects('搜索')
    expect(search[0].score).toBe(9.1)
    expect(search[0].rank).toBe(12)

    const col = await fetchUserCollections('demo', ['watching'])
    expect(col.items[0].score).toBe(7.5)
    expect(col.items[0].rank).toBe(888)
    expect(col.items[0].userRate).toBe(8)
    expect(col.items[1].score).toBeNull()
    expect(col.items[1].rank).toBeNull()
    expect(col.items[1].userRate).toBeNull()
  })
})
