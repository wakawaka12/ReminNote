import type { ReminNoteApi } from '../../shared/types'

declare global {
  interface Window {
    reminnote: ReminNoteApi
  }
}

export {}
