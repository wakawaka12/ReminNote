import { saveAttachmentBlob } from './db'

function makeFileName(ext: string): string {
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg'
  const rand = Math.random().toString(36).slice(2, 8)
  return `m-${Date.now()}-${rand}.${safeExt}`
}

/**
 * 压缩过大图片并写入本地 IndexedDB 附件库，返回可供 task/note 引用的安全文件名。
 */
export async function saveImageFileToLocal(file: File | Blob, hintExt = 'jpg'): Promise<string> {
  const mime = file.type || 'image/jpeg'
  const ext =
    mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : hintExt
  const fileName = makeFileName(ext)

  // GIF 或小于 900KB 的图片直接原图保存
  if (ext === 'gif' || file.size <= 900 * 1024) {
    await saveAttachmentBlob(fileName, file)
    return fileName
  }

  try {
    const bitmap = await createImageBitmap(file)
    const maxDim = 1600
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    )
    if (compressed && compressed.size > 0) {
      const jpgName = makeFileName('jpg')
      await saveAttachmentBlob(jpgName, compressed)
      return jpgName
    }
  } catch {
    // 压缩失败则回退原图保存
  }

  await saveAttachmentBlob(fileName, file)
  return fileName
}

export async function saveBase64ImageToLocal(base64: string, mime = 'image/jpeg'): Promise<string> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const blob = new Blob([bytes], { type: mime })
  return saveImageFileToLocal(blob)
}
