import { describe, expect, it } from 'vitest'
import {
  buildKazumiDeepLink,
  detectKazumiPath,
  isKazumiPathAvailable,
  KAZUMI_MSIX_PREFIX
} from '../kazumi'

describe('kazumi detection & availability', () => {
  it('优先命中常见便携/安装版 .exe 路径', () => {
    const found = detectKazumiPath({
      localAppData: 'C:\\Users\\demo\\AppData\\Local',
      exists: (p) => p === 'C:\\Program Files\\Kazumi\\kazumi.exe' || p.endsWith('Packages'),
      readDir: () => ['com.flutter.kazumi_wbnnev551gwxy']
    })
    expect(found).toBe('C:\\Program Files\\Kazumi\\kazumi.exe')
  })

  it('未找到任何 Kazumi 安装时返回空字符串', () => {
    const found = detectKazumiPath({
      localAppData: 'C:\\Users\\demo\\AppData\\Local',
      exists: () => false,
      readDir: () => []
    })
    expect(found).toBe('')
  })

  it('未找到 .exe 时自动识别 MSIX/商店版包名', () => {
    const found = detectKazumiPath({
      localAppData: 'C:\\Users\\demo\\AppData\\Local',
      exists: (p) => p === 'C:\\Users\\demo\\AppData\\Local\\Packages',
      readDir: () => ['Microsoft.WindowsTerminal_abc', 'com.flutter.kazumi_wbnnev551gwxy']
    })
    expect(found).toBe(`${KAZUMI_MSIX_PREFIX}com.flutter.kazumi_wbnnev551gwxy!kazumi`)
  })

  it('isKazumiPathAvailable 正确校验普通 exe 与 msix 目标', () => {
    const opts = {
      localAppData: 'C:\\Users\\demo\\AppData\\Local',
      exists: (p: string) =>
        p === 'C:\\Users\\demo\\AppData\\Local\\Packages\\com.flutter.kazumi_wbnnev551gwxy' ||
        p === 'D:\\Apps\\Kazumi\\kazumi.exe'
    }
    expect(isKazumiPathAvailable('C:\\Missing\\Kazumi\\kazumi.exe', opts)).toBe(false)
    expect(isKazumiPathAvailable('D:\\Apps\\Kazumi\\kazumi.exe', opts)).toBe(true)
    expect(
      isKazumiPathAvailable(`${KAZUMI_MSIX_PREFIX}com.flutter.kazumi_wbnnev551gwxy!kazumi`, opts)
    ).toBe(true)
    expect(isKazumiPathAvailable(`${KAZUMI_MSIX_PREFIX}com.flutter.other!app`, opts)).toBe(false)
  })

  it('buildKazumiDeepLink 优先生成番剧详情页协议并支持标题搜索回退', () => {
    expect(buildKazumiDeepLink({ bgmSubjectId: 400602, title: '葬送的芙莉莲' })).toBe(
      'kazumi://bangumi/400602'
    )
    expect(buildKazumiDeepLink({ bgmSubjectId: null, title: ' 胆大党 ' })).toBe(
      'kazumi://search?query=%E8%83%86%E5%A4%A7%E5%85%9A'
    )
    expect(buildKazumiDeepLink({ bgmSubjectId: 0, title: '测试番' })).toBe(
      'kazumi://search?query=%E6%B5%8B%E8%AF%95%E7%95%AA'
    )
    expect(buildKazumiDeepLink({ bgmSubjectId: -1, title: '   ' })).toBeNull()
    expect(buildKazumiDeepLink()).toBeNull()
  })
})
