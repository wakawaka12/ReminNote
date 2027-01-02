import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import dayjs from 'dayjs'
import type { NoteItem } from '../shared/types'
import type { DataPaths } from './paths'

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024

function detectImageExt(buf: Buffer): string | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return '.png'
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg'
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp'
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return '.gif'
  }
  return null
}

/**
 * 将剪贴板或二进制图片 Buffer 保存至 data/attachments/，按真实魔数确定扩展名并返回纯文件名。
 */
export function saveAttachmentPng(attachmentsDir: string, pngBuffer: Buffer): string {
  if (pngBuffer.length === 0 || pngBuffer.length > MAX_ATTACHMENT_BYTES) {
    throw new Error('图片大小超出限制（上限 15 MB）')
  }
  const detectedExt = detectImageExt(pngBuffer)
  if (!detectedExt) {
    throw new Error('无效的图片文件格式')
  }
  const fileName = `${Date.now()}-${randomBytes(3).toString('hex')}${detectedExt}`
  writeFileSync(join(attachmentsDir, fileName), pngBuffer)
  return fileName
}

/**
 * 将本地选择的图片文件安全复制到 data/attachments/，返回纯文件名。
 */
export function saveAttachmentFromFile(attachmentsDir: string, srcFilePath: string): string {
  if (!existsSync(srcFilePath)) {
    throw new Error('所选图片文件不存在')
  }
  const st = statSync(srcFilePath)
  if (st.size === 0 || st.size > MAX_ATTACHMENT_BYTES) {
    throw new Error('图片大小超出限制（上限 15 MB）')
  }
  const buf = readFileSync(srcFilePath)
  const detectedExt = detectImageExt(buf)
  if (!detectedExt) {
    throw new Error('仅支持有效的 PNG / JPEG / WEBP / GIF 图片')
  }
  const rawExt = extname(srcFilePath).toLowerCase()
  const safeExt = ALLOWED_IMAGE_EXTS.has(rawExt) ? rawExt : detectedExt
  const fileName = `${Date.now()}-${randomBytes(3).toString('hex')}${safeExt}`
  writeFileSync(join(attachmentsDir, fileName), buf)
  return fileName
}

function toSafeSlug(input: string): string {
  const stripped = input
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
  const sliced = Array.from(stripped).slice(0, 20).join('')
  return sliced || 'spark'
}

/**
 * 将拾光闪念归档为标准 Markdown 文件（含 YAML frontmatter），若有截图同步复制到 notes/assets/。
 */
export function exportNoteToMarkdown(note: NoteItem, paths: DataPaths): string {
  const created = dayjs(note.createdAt)
  const datePrefix = created.format('YYYY-MM-DD')
  const slug = toSafeSlug(note.content)
  const shortId = note.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'note'
  const fileName = `${datePrefix}-${slug}-${shortId}.md`

  let copiedImageName: string | null = null
  if (note.imagePath) {
    const safeName = basename(note.imagePath)
    const srcPath = join(paths.attachmentsDir, safeName)
    if (existsSync(srcPath)) {
      copyFileSync(srcPath, join(paths.notesAssetsDir, safeName))
      copiedImageName = safeName
    }
  }

  const lines: string[] = [
    '---',
    `id: ${note.id}`,
    `created_at: ${created.toISOString()}`,
    'source: ReminNote v2'
  ]
  if (note.url) lines.push(`url: ${JSON.stringify(note.url)}`)
  if (copiedImageName) lines.push(`image: "./assets/${copiedImageName}"`)
  lines.push('---', '', note.content, '')

  if (note.url && /^https?:\/\//i.test(note.url.trim()) && !note.content.includes(note.url)) {
    lines.push(`[相关链接](${note.url.trim()})`, '')
  }
  if (copiedImageName) {
    lines.push(`![灵感附图](./assets/${copiedImageName})`, '')
  }

  writeFileSync(join(paths.notesDir, fileName), lines.join('\n'), 'utf8')
  return fileName
}
