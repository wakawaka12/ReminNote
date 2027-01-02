/**
 * 构造 Kazumi 官方深层链接（跨桌面端与 Android 手机端复用）：
 * - 有合法 Bangumi subjectId -> kazumi://bangumi/<id>（直达番剧详情页）
 * - 无 ID 但有标题 -> kazumi://search?query=<title>（回退搜索页）
 */
export function buildKazumiDeepLink(input?: {
  bgmSubjectId?: number | null
  title?: string | null
}): string | null {
  const id = input?.bgmSubjectId
  if (typeof id === 'number' && Number.isInteger(id) && id > 0) {
    return `kazumi://bangumi/${id}`
  }
  const title = input?.title?.trim() ?? ''
  if (title) {
    return `kazumi://search?query=${encodeURIComponent(title)}`
  }
  return null
}
