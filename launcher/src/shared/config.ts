// Edit these before you ship McLauncher to your friends.
export const CONFIG = {
  serverName: 'La Gran Serie',
  // Test server on TickHosting (free plan, renew every 12h, sleeps until someone joins). The port comes from the
  // subdomain's SRV record. Local server instead: 'localhost' / 25565. Real host later: see MIGRATION.md.
  serverAddress: 'lgstest.mineserver.uno', // your server's public IP or domain
  serverPort: 40223,

  minecraft: '26.3',
  fabricLoader: '0.20.1',

  // Where the modpack manifest and advent/event content live (GitHub raw or Releases).
  manifestUrl: 'https://raw.githubusercontent.com/McAuto1/McLauncher/main/modpack/manifest.json',
  contentUrl: 'https://raw.githubusercontent.com/McAuto1/McLauncher/main/modpack/content.json',

  // Your own Azure app (approved by Mojang). Empty = msmc's built-in default, OK for local testing only.
  azureClientId: '',

  // McLauncher's web API (advent cases, items, wardrobe, friends' cards, join tickets). It runs on Supabase
  // (function mcl-api), so it works while the Minecraft server is off. Join tickets are signed with the same
  // secret as ticket-secret in McLauncherGuard's config.yml (Supabase table settings, key ticket_secret).
  apiUrl: 'https://clyucqcuhfajuomuefoh.supabase.co/functions/v1/mcl-api',

  // Where cosmetics art lives (catalog.json, capes/, hats/). Must end with a slash. Bundled copies are the fallback.
  cosmeticsUrl: 'https://raw.githubusercontent.com/McAuto1/McLauncher/main/modpack/cosmetics/',

  // Chat (Supabase). Works even when the Minecraft server is off. The key is the public "publishable" key:
  // safe to ship, the database rules decide what each player can read and write.
  chatUrl: 'https://clyucqcuhfajuomuefoh.supabase.co',
  chatKey: 'sb_publishable_AwIJjLilUMJRtfxJVS5a5Q_f5Lt78_H',

  // How often McLauncher looks for a new version of itself and of the modpack/news.
  updateCheckMinutes: 10,
  // GitHub repo whose Releases hold new McLauncher versions (same as "publish" in package.json).
  updateRepo: 'McAuto1/McLauncher',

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
  /** The X keeps McLauncher running in the tray (for pop-ups). */
  tray: boolean
  /** Windows pop-ups: server up, teammates, DMs, events, restarts. */
  notify: boolean
  /** Download modpack updates in the background. */
  prefetch: boolean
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
  lang: 'auto',
  tray: true,
  notify: true,
  prefetch: true
}

export interface Track { title: string; url: string; /** plays first (McLauncher's own Christmas song) */ first?: boolean }

/**
 * Songs the launcher plays, taken from Minecraft's own game files (sound path without .ogg).
 * The rest of the soundtrack plays in game: see companion-mod assets/minecraft/sounds.json.
 */
// Plus McLauncher's own Christmas song in resources/music (made by scripts/music/make-christmas.cjs), which plays first.
export const LAUNCHER_SONGS: { title: string; sound: string }[] = [
  { title: 'Sweden · C418', sound: 'music/game/sweden' },
  { title: 'Wet Hands · C418', sound: 'music/game/wet_hands' },
  { title: 'Subwoofer Lullaby · C418', sound: 'music/game/subwoofer_lullaby' },
  { title: 'Moog City 2 · C418', sound: 'music/menu/moog_city_2' }
]
export interface ModEntry { id: string; name: string; version: string; path: string; sha1: string; ok: boolean | null }

export interface ServerStatus {
  online: boolean
  players: number
  max: number
  names: string[]
  pingMs: number
}

/** at: when the day's event starts, with its time zone (e.g. 2026-12-12T21:00:00+01:00). McLauncher reminds 10 min before. */
export interface AdventDay { day: number; title: string; detail?: string; at?: string }

/** Launcher layout set from YesDrip's dev tools: scene pieces to hide and which tabs show, in order. */
export interface UiConfig { hide: string[]; tabs: string[] }

export interface Content {
  season: string
  advent: AdventDay[]
  friends: string[]
  secretSanta: { drawDate: string; note: string }
  news: string[]
  /** Title screen phrases in Minecraft. "
" makes a second line. */
  splashes?: string[]
  ui?: Partial<UiConfig>
}

export interface Account { name: string; uuid: string; skin?: string; slim?: boolean }

// ---- cosmetics (shapes match modpack/cosmetics/catalog.json and the plugin's API) ----
export type Slot = 'cape' | 'hat' | 'name' | 'trail' | 'card'
export const SLOTS: Slot[] = ['cape', 'hat', 'name', 'trail', 'card']
/** 'secret' is only for items found through a secret (never in cases). */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'secret'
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
  /** How a trail moves: drift, puff, helix, notes, rise or spark (drawn by the server plugin). */
  style?: string
  card?: { colors: [string, string]; pattern: string; accent: string }
  /** Only found through this secret (never in cases). */
  secret?: string
}
export interface CaseType { id: string; when: string; name: L10n; colors: [string, string]; odds: Partial<Record<Rarity, number>> }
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
  /** Set when the account was paused for tampering. Only an admin can clear it. */
  paused?: string
  pausedAt?: number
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
