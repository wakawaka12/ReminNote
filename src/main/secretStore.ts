import { safeStorage } from 'electron'

const ENC_PREFIX = 'enc:'

/**
 * 使用 Electron safeStorage（Windows DPAPI）加密敏感凭据落盘；
 * 不可用时优雅回退明文并兼容读取历史明文配置，确保不丢现有连接。
 */
export function encryptSecret(plain: string): string {
  if (!plain) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `${ENC_PREFIX}${safeStorage.encryptString(plain).toString('base64')}`
    }
  } catch {
    // 某些精简系统环境可能不支持 safeStorage
  }
  return plain
}

export function decryptSecret(stored: string | undefined): string {
  if (!stored) return ''
  if (!stored.startsWith(ENC_PREFIX)) return stored
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const buf = Buffer.from(stored.slice(ENC_PREFIX.length), 'base64')
      return safeStorage.decryptString(buf)
    }
  } catch {
    return ''
  }
  return ''
}
