import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { DEFAULT_PET_HIT_BOX } from '../shared/pet'
import type {
  PetDialoguePack,
  PetFacing,
  PetPose,
  PetSkinHitBox,
  PetSkinManifest,
  PetSkinSummary,
  PetSpriteAsset
} from '../shared/types'

export type LoadedPetSkin = {
  summary: PetSkinSummary
  manifest: PetSkinManifest
  dialogue: PetDialoguePack
  skinDir: string
  source: 'builtin' | 'user'
}

const VALID_SKIN_ID_RE = /^[a-z0-9_-]{1,40}$/
const ALLOWED_POSES: Set<string> = new Set([
  'idle',
  'blink',
  'pet_head',
  'poke_body',
  'drag',
  'eat',
  'alert',
  'sleep',
  'watch_anime',
  'walk',
  'peek_left',
  'peek_right'
])

export function resolveBuiltinPetsDir(isPackaged: boolean): string {
  if (isPackaged) {
    return join(process.resourcesPath, 'pets')
  }
  return join(__dirname, '../../resources/pets')
}

export function isSafeSkinId(id: string): boolean {
  return VALID_SKIN_ID_RE.test(id)
}

/**
 * 校验皮肤相对文件路径并防止 `..` 路径穿越。
 */
export function resolveSafeSkinFilePath(skinDir: string, relFile: string): string | null {
  if (!relFile || relFile.includes('\0') || relFile.includes('..') || /^[\\/]|^[a-zA-Z]:/.test(relFile)) {
    return null
  }
  const base = resolve(skinDir)
  const target = resolve(base, relFile)
  if (target !== base && !target.startsWith(base + sep)) {
    return null
  }
  if (existsSync(base) && existsSync(target)) {
    try {
      const realBase = realpathSync(base)
      const realTarget = realpathSync(target)
      if (realTarget !== realBase && !realTarget.startsWith(realBase + sep)) {
        return null
      }
    } catch {
      return null
    }
  }
  return target
}

export function toPetAssetUrl(source: 'builtin' | 'user', skinId: string, relFile: string): string {
  const host = source === 'builtin' ? 'pet-builtin' : 'pet-user'
  const safeParts = relFile.split(/[\\/]/).map((p) => encodeURIComponent(p)).join('/')
  return `remin-asset://${host}/${encodeURIComponent(skinId)}/${safeParts}`
}

function normalizeHitBox(raw: unknown): PetSkinHitBox {
  if (!raw || typeof raw !== 'object') return DEFAULT_PET_HIT_BOX
  const obj = raw as Record<string, unknown>
  const num = (k: keyof PetSkinHitBox, fallback: number): number => {
    const v = Number(obj[k])
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : fallback
  }
  return {
    x: num('x', DEFAULT_PET_HIT_BOX.x),
    y: num('y', DEFAULT_PET_HIT_BOX.y),
    w: Math.max(0.2, num('w', DEFAULT_PET_HIT_BOX.w)),
    h: Math.max(0.2, num('h', DEFAULT_PET_HIT_BOX.h)),
    headRatio: Math.max(0.15, Math.min(0.75, num('headRatio', DEFAULT_PET_HIT_BOX.headRatio)))
  }
}

function validateAssetEntry(
  raw: unknown,
  skinDir: string,
  source: 'builtin' | 'user',
  skinId: string
): PetSpriteAsset | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const file = typeof obj['file'] === 'string' ? obj['file'].trim() : ''
  const absPath = resolveSafeSkinFilePath(skinDir, file)
  if (!absPath || !existsSync(absPath)) return null

  const url = toPetAssetUrl(source, skinId, file)
  const type = obj['type']
  if (type === 'sheet') {
    const frames = Math.max(1, Math.round(Number(obj['frames']) || 1))
    const fps = Math.max(1, Math.min(30, Math.round(Number(obj['fps']) || 8)))
    return { type: 'sheet', file, frames, fps, url }
  }
  if (type === 'video') {
    return { type: 'video', file, url }
  }
  return { type: 'image', file, url }
}

export function validateSkinManifest(
  raw: unknown,
  skinDir: string,
  source: 'builtin' | 'user' = 'builtin'
): PetSkinManifest | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const id = typeof obj['id'] === 'string' ? obj['id'].trim() : ''
  const name = typeof obj['name'] === 'string' ? obj['name'].trim() : ''
  if (!isSafeSkinId(id) || !name) return null

  const rawStates = obj['states']
  if (!rawStates || typeof rawStates !== 'object') return null
  const statesObj = rawStates as Record<string, unknown>
  const idleAsset = validateAssetEntry(statesObj['idle'], skinDir, source, id)
  if (!idleAsset) return null

  const states: Partial<Record<PetPose, PetSpriteAsset>> = { idle: idleAsset }
  for (const [pose, entry] of Object.entries(statesObj)) {
    if (pose === 'idle' || !ALLOWED_POSES.has(pose)) continue
    const validated = validateAssetEntry(entry, skinDir, source, id)
    if (validated) states[pose as PetPose] = validated
  }

  const defaultFacing: PetFacing = obj['defaultFacing'] === 'left' ? 'left' : 'right'
  const rawAvatar = typeof obj['avatar'] === 'string' ? obj['avatar'].trim() : ''
  const avatarPath = rawAvatar ? resolveSafeSkinFilePath(skinDir, rawAvatar) : null
  const avatar = avatarPath && existsSync(avatarPath) ? rawAvatar : (states.idle?.file ?? '')

  return {
    id,
    name,
    subtitle: typeof obj['subtitle'] === 'string' ? obj['subtitle'].trim() : '',
    tier: Number.isFinite(Number(obj['tier'])) ? Number(obj['tier']) : 2,
    defaultFacing,
    hitBox: normalizeHitBox(obj['hitBox']),
    avatar,
    license: typeof obj['license'] === 'string' ? obj['license'].trim() : 'Custom',
    author: typeof obj['author'] === 'string' ? obj['author'].trim() : 'Unknown',
    states
  }
}

function loadDialoguePack(skinDir: string, fallback: PetDialoguePack = {}): PetDialoguePack {
  const path = join(skinDir, 'dialogue.json')
  if (!existsSync(path)) return fallback
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object') return fallback
    const out: PetDialoguePack = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        const lines = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        if (lines.length > 0) out[k as keyof PetDialoguePack] = lines
      }
    }
    return Object.keys(out).length > 0 ? out : fallback
  } catch {
    return fallback
  }
}

function scanSkinDir(dir: string, source: 'builtin' | 'user'): LoadedPetSkin[] {
  if (!existsSync(dir)) return []
  const loaded: LoadedPetSkin[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const skinDir = join(dir, entry.name)
    const manifestPath = join(skinDir, 'manifest.json')
    if (!existsSync(manifestPath)) continue
    try {
      const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown
      const manifest = validateSkinManifest(raw, skinDir, source)
      if (!manifest) continue
      const avatarUrl = manifest.avatar
        ? toPetAssetUrl(source, manifest.id, manifest.avatar)
        : (manifest.states.idle?.url ?? '')
      const summary: PetSkinSummary = {
        id: manifest.id,
        name: manifest.name,
        subtitle: manifest.subtitle,
        tier: manifest.tier,
        source,
        defaultFacing: manifest.defaultFacing,
        hitBox: manifest.hitBox,
        avatarUrl,
        license: manifest.license,
        author: manifest.author,
        hasWalkSheet: manifest.states.walk?.type === 'sheet' || manifest.states.walk?.type === 'video',
        states: manifest.states
      }
      loaded.push({
        summary,
        manifest,
        dialogue: loadDialoguePack(skinDir),
        skinDir,
        source
      })
    } catch {
      // 单个皮肤包损坏不阻断其他皮肤加载
    }
  }
  return loaded
}

/**
 * 加载内置与用户自定义皮肤包（同 id 用户包覆盖内置包），按梯队与 id 排序。
 */
export function loadAllPetSkins(builtinDir: string, userDir: string): LoadedPetSkin[] {
  const map = new Map<string, LoadedPetSkin>()
  for (const skin of scanSkinDir(builtinDir, 'builtin')) {
    map.set(skin.summary.id, skin)
  }
  for (const skin of scanSkinDir(userDir, 'user')) {
    map.set(skin.summary.id, skin)
  }
  return Array.from(map.values()).sort(
    (a, b) => a.summary.tier - b.summary.tier || a.summary.id.localeCompare(b.summary.id)
  )
}
