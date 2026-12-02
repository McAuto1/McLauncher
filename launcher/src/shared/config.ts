// Edit these before you ship McLauncher to your friends.
export const CONFIG = {
  serverName: 'La Gran Serie',
  serverAddress: 'play.example.com', // your PebbleHost address
  serverPort: 25565,

  minecraft: '26.3',
  fabricLoader: '0.20.1',

  // Where the modpack manifest and advent/event content live (GitHub raw or Releases).
  manifestUrl: 'https://raw.githubusercontent.com/CHANGE_ME/mclauncher/main/modpack/manifest.json',
  contentUrl: 'https://raw.githubusercontent.com/CHANGE_ME/mclauncher/main/modpack/content.json',

  // Your own Azure app (approved by Mojang). Empty = msmc's built-in default, OK for local testing only.
  azureClientId: '',

  // The McLauncherGuard plugin's web API (its own open port on PebbleHost, see config.yml -> api.port).
  apiUrl: 'http://play.example.com:25566',

  // Where cosmetics art lives (catalog.json, capes/, hats/). Must end with a slash. Bundled copies are the fallback.
  cosmeticsUrl: 'https://raw.githubusercontent.com/CHANGE_ME/mclauncher/main/modpack/cosmetics/',

  // How often McLauncher looks for a new version of itself and of the modpack/news.
  updateCheckMinutes: 10,

  christmas: '2026-12-25T00:00:00'
} as const

export type Graphics = 'auto' | 'fancy' | 'fast'
export type Lang = 'auto' | 'en' | 'es'

export interface Settings {
  ramMb: number
  closeOnLaunch: boolean
  graphics: Graphics
  world3d: boolean
  sfx: boolean
  sfxVolume: number
  music: boolean
  musicVolume: number
  lang: Lang
}

export const DEFAULT_SETTINGS: Settings = {
  ramMb: 4096,
  closeOnLaunch: false,
  graphics: 'auto',
  world3d: true,
  sfx: true,
  sfxVolume: 0.6,
  music: true,
  musicVolume: 0.25,
  lang: 'auto'
}

export interface Track { title: string; url: string }
export interface ModEntry { id: string; name: string; version: string; path: string; sha1: string; ok: boolean | null }

export interface ServerStatus {
  online: boolean
  players: number
  max: number
  names: string[]
  pingMs: number
}

export interface AdventDay { day: number; title: string; detail?: string }

/** Launcher layout set from YesDrip's dev tools: scene pieces to hide and which tabs show, in order. */
export interface UiConfig { hide: string[]; tabs: string[] }

export interface Content {
  season: string
  advent: AdventDay[]
  friends: string[]
  secretSanta: { drawDate: string; note: string }
  news: string[]
  ui?: Partial<UiConfig>
}

export interface Account { name: string; uuid: string; skin?: string; slim?: boolean }

// ---- cosmetics (shapes match modpack/cosmetics/catalog.json and the plugin's API) ----
export type Slot = 'cape' | 'hat' | 'name' | 'trail' | 'card'
export const SLOTS: Slot[] = ['cape', 'hat', 'name', 'trail', 'card']
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'
export interface L10n { en: string; es: string }
export interface CatalogItem {
  id: string
  type: Slot
  rarity: Rarity
  name: L10n
  enabled?: boolean
  texture?: string
  model?: string
  icon?: string
  colors?: string[]
  particle?: string
  card?: { colors: [string, string]; pattern: string; accent: string }
}
export interface CaseType { id: string; when: string; name: L10n; colors: [string, string]; odds: Record<Rarity, number> }
export interface Catalog {
  rarities: Array<{ id: Rarity; color: string; name: L10n }>
  cases: CaseType[]
  specialDays: string[]
  items: CatalogItem[]
}
export interface Me {
  uuid: string
  name: string
  admin: boolean
  today: string
  owned: Record<string, number>
  doors: Record<string, string>
  bonus: Record<string, number>
  equipped: Partial<Record<Slot, string>>
}
export interface OpenResult { item: string; case: string; duplicate: boolean }
export interface PublicPlayer {
  uuid: string
  name: string
  equipped: Partial<Record<Slot, string>>
  items: number
  best?: Rarity
  online: boolean
  lastSeen: number
}
export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export type LaunchStep = { id: string; label: string; state: 'run' | 'ok' | 'warn' | 'fail' }
