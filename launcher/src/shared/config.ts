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

  // Shared with the Paper plugin (config.yml -> ticket-secret). Change it, keep it private.
  ticketSecret: 'change-me-to-a-long-random-string',

  christmas: '2026-12-25T00:00:00'
} as const

export interface Settings {
  ramMb: number
  closeOnLaunch: boolean
  snow: boolean
}

export const DEFAULT_SETTINGS: Settings = { ramMb: 4096, closeOnLaunch: false, snow: true }

export interface ServerStatus {
  online: boolean
  players: number
  max: number
  names: string[]
  pingMs: number
}

export interface AdventDay { day: number; title: string; detail?: string }
export interface Content {
  season: string
  advent: AdventDay[]
  friends: string[]
  secretSanta: { drawDate: string; note: string }
  news: string[]
}

export interface Account { name: string; uuid: string }

export type LaunchStep = { id: string; label: string; state: 'run' | 'ok' | 'warn' | 'fail' }
