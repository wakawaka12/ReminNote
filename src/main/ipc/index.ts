import { registerAnimeIpc } from './registerAnimeIpc'
import { registerScheduleNotesIpc } from './registerScheduleNotesIpc'
import { registerSettingsSyncIpc } from './registerSettingsSyncIpc'
import { registerWindowPetIpc } from './registerWindowPetIpc'
import type { MainIpcContext } from './types'

export function registerAllMainIpc(ctx: MainIpcContext): void {
  registerWindowPetIpc(ctx)
  registerScheduleNotesIpc(ctx)
  registerAnimeIpc(ctx)
  registerSettingsSyncIpc(ctx)
}

export type { MainIpcContext }
