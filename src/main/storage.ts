import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import dayjs from 'dayjs'
import type { NoteItem } from '../shared/types'
import type { DataPaths } from './paths'

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

/**
 * 将剪贴板 PNG Buffer 保存至 data/attachments/，返回纯文件名。
 */
export function saveAttachmentPng(attachmentsDir: string, pngBuffer: Buffer): string {
  const fileName = `${Date.now()}-${randomBytes(3).toString('hex')}.png`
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
  const rawExt = extname(srcFilePath).toLowerCase()
  const safeExt = ALLOWED_IMAGE_EXTS.has(rawExt) ? rawExt : '.png'
  const fileName = `${Date.now()}-${randomBytes(3).toString('hex')}${safeExt}`
  copyFileSync(srcFilePath, join(attachmentsDir, fileName))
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

  if (note.url && !note.content.includes(note.url)) {
    lines.push(`[相关链接](${note.url})`, '')
  }
  if (copiedImageName) {
    lines.push(`![灵感附图](./assets/${copiedImageName})`, '')
  }

  writeFileSync(join(paths.notesDir, fileName), lines.join('\n'), 'utf8')
  return fileName
}
