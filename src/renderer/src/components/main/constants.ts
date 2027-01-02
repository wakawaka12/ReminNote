import type { CandidateSortBy } from '@shared/anime'
import type { AnimeCollectionStatus, AnimeSortBy, TaskRepeatRule } from '@shared/types'

export type AnimeTabId = 'airing' | 'backlog' | 'wish' | 'on_hold' | 'completed'
export type PageId = 'schedule' | 'sparks' | 'anime' | 'settings'
export type SettingsSection =
  | 'root'
  | 'pet'
  | 'sync'
  | 'reminders'
  | 'bangumi'
  | 'quota'
  | 'appearance'
  | 'data'

export const SYNC_TYPE_OPTIONS: { id: AnimeCollectionStatus; label: string }[] = [
  { id: 'watching', label: '在看' },
  { id: 'wish', label: '想看' },
  { id: 'on_hold', label: '搁置' },
  { id: 'completed', label: '看过' }
]

export const ANIME_PAGE_SIZE = 40

export const ANIME_SORT_OPTIONS: { value: AnimeSortBy; label: string }[] = [
  { value: 'default', label: '默认排序' },
  { value: 'score_desc', label: '评分最高' },
  { value: 'score_asc', label: '评分最低' },
  { value: 'rank_asc', label: '排名最高' },
  { value: 'user_rate_desc', label: '我的评分' },
  { value: 'air_date_desc', label: '最新开播' },
  { value: 'progress_desc', label: '观看进度' },
  { value: 'title_asc', label: '名称排序' }
]

export const BGM_CANDIDATE_SORT_OPTIONS: { value: CandidateSortBy; label: string }[] = [
  { value: 'default', label: '默认排序' },
  { value: 'score_desc', label: '评分最高' },
  { value: 'score_asc', label: '评分最低' },
  { value: 'rank_asc', label: '排名最高' },
  { value: 'title_asc', label: '名称排序' }
]

export const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
export const WEEK_STRIP_NAMES = ['一', '二', '三', '四', '五', '六', '日']
export const SUB_OFFSET_OPTIONS = [0, 30, 45, 60, 90, 120]

export const REPEAT_TEXT: Record<TaskRepeatRule, string> = {
  none: '',
  daily: '每天',
  weekday: '工作日',
  weekly: '每周'
}

export function getAssetUrl(fileName: string): string {
  return `remin-asset://local/${encodeURIComponent(fileName)}`
}
