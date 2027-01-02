import { beforeEach, describe, expect, it, vi } from 'vitest'

type SettingRow = { key: string; value: string; updatedAt: number }

const memSettings = new Map<string, SettingRow>()
const nativeSecrets = new Map<string, string>()
let mockNative = true
let mockSaveSecretResult = true

vi.mock('idb', () => ({
  openDB: async () => ({
    get: async (store: string, key: string) => (store === 'settings' ? memSettings.get(key) : undefined),
    getAll: async (store: string) => (store === 'settings' ? Array.from(memSettings.values()) : []),
    put: async (store: string, row: SettingRow) => {
      if (store === 'settings') memSettings.set(row.key, row)
    },
    delete: async (store: string, key: string) => {
      if (store === 'settings') memSettings.delete(key)
    }
  })
}))

vi.mock('../nativeBridge', () => ({
  isAndroidNative: () => mockNative,
  getNativeSecrets: async () => Object.fromEntries(nativeSecrets.entries()),
  saveNativeSecret: async (key: string, value: string) => {
    if (!mockSaveSecretResult) return false
    nativeSecrets.set(key, value)
    return true
  }
}))

import { getAllSettingsMap, getSetting, setSetting } from '../db'

describe('mobile/db secret storage & migration', () => {
  beforeEach(() => {
    memSettings.clear()
    nativeSecrets.clear()
    mockNative = true
    mockSaveSecretResult = true
  })

  it('migrates legacy plaintext secret from IndexedDB into native KeyStore when saveSecret succeeds', async () => {
    memSettings.set('bangumiToken', { key: 'bangumiToken', value: 'bgm-legacy', updatedAt: 100 })
    memSettings.set('cloudSyncToken', { key: 'cloudSyncToken', value: 'sync-legacy', updatedAt: 100 })

    const one = await getSetting('bangumiToken')
    expect(one).toBe('bgm-legacy')
    expect(nativeSecrets.get('bangumiToken')).toBe('bgm-legacy')
    expect(memSettings.has('bangumiToken')).toBe(false)

    const all = await getAllSettingsMap()
    expect(all['cloudSyncToken']).toBe('sync-legacy')
    expect(nativeSecrets.get('cloudSyncToken')).toBe('sync-legacy')
    expect(memSettings.has('cloudSyncToken')).toBe(false)
  })

  it('preserves plaintext fallback in IndexedDB when native saveSecret fails', async () => {
    mockSaveSecretResult = false
    memSettings.set('cloudSyncWebdavPassword', {
      key: 'cloudSyncWebdavPassword',
      value: 'dav-pass-123',
      updatedAt: 100
    })

    const read = await getSetting('cloudSyncWebdavPassword')
    expect(read).toBe('dav-pass-123')
    expect(memSettings.get('cloudSyncWebdavPassword')?.value).toBe('dav-pass-123')

    await setSetting('cloudSyncToken', 'new-token-value', 200)
    expect(memSettings.get('cloudSyncToken')?.value).toBe('new-token-value')
    expect(nativeSecrets.has('cloudSyncToken')).toBe(false)
  })

  it('writes secret to native KeyStore and removes IndexedDB row on setSetting success', async () => {
    memSettings.set('cloudSyncToken', { key: 'cloudSyncToken', value: 'old', updatedAt: 1 })
    await setSetting('cloudSyncToken', 'updated-secret', 500)
    expect(nativeSecrets.get('cloudSyncToken')).toBe('updated-secret')
    expect(memSettings.has('cloudSyncToken')).toBe(false)
  })
})
