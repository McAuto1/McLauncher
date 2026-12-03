import { app } from 'electron'
import { CONFIG } from '../shared/config'
import type { Me, OpenResult, PublicPlayer } from '../shared/config'
import { session } from './auth'

/**
 * Talks to McLauncher's web API on Supabase (advent cases, items, friends' cards, join tickets).
 * Sign-in works like joining a Minecraft server: we tell Mojang we're "joining" a one-time code,
 * then the API asks Mojang to confirm. No password or token ever reaches it.
 */

interface Token { value: string; uuid: string; name: string; admin: boolean; until: number }
let token: Token | null = null
let signingIn: Promise<Token> | null = null

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function raw<T>(method: 'GET' | 'POST', path: string, body?: unknown, auth?: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(CONFIG.apiUrl + path, {
      method,
      headers: {
        'User-Agent': 'McLauncher',
        // The API refuses join tickets to versions older than the latest release.
        'x-mcl-version': app.getVersion(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth ? { 'x-mcl-session': auth } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000)
    })
  } catch {
    throw new ApiError(`Can't reach ${CONFIG.serverName}'s McLauncher service right now.`, 0)
  }
  let data: any = null
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(data?.error ?? `HTTP ${res.status}`, res.status)
  return data as T
}

async function signIn(): Promise<Token> {
  const mc = await session()
  if (!mc.profile) throw new Error('This account does not own Minecraft Java Edition.')
  const { serverId } = await raw<{ serverId: string }>('POST', '/api/auth/start', {})
  const join = await fetch('https://sessionserver.mojang.com/session/minecraft/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'McLauncher' },
    body: JSON.stringify({ accessToken: mc.mcToken, selectedProfile: mc.profile.id.replace(/-/g, ''), serverId }),
    signal: AbortSignal.timeout(12000)
  })
  if (!join.ok) throw new Error(`Mojang didn't accept the sign-in (HTTP ${join.status}). Try again in a minute.`)
  const r = await raw<{ token: string; uuid: string; name: string; admin: boolean }>(
    'POST', '/api/auth/finish', { name: mc.profile.name, serverId })
  return { value: r.token, uuid: r.uuid, name: r.name, admin: r.admin, until: Date.now() + 23 * 3600_000 }
}

async function ensureToken(): Promise<Token> {
  if (token && token.until > Date.now()) return token
  signingIn ??= signIn().finally(() => { signingIn = null })
  token = await signingIn
  return token
}

/** Signed-in call. Signs in again once if the API forgot us (expiry). */
async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const t = await ensureToken()
  try {
    return await raw<T>(method, path, body, t.value)
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e
    token = null
    return raw<T>(method, path, body, (await ensureToken()).value)
  }
}

export const forgetApiSession = () => { token = null }

export const apiPing = () => raw<{ ok: boolean; today: string; firstDoor: string; lastDoor: string; zone?: string }>('GET', '/api/ping')
export const apiCatalog = () => raw<unknown>('GET', '/api/catalog')
export const apiPlayers = () => raw<{ players: PublicPlayer[] }>('GET', '/api/players').then((r) => r.players)

export const apiMe = () => call<Me>('GET', '/api/me')
export const apiOpen = (req: { door: string } | { bonus: string }) => call<OpenResult>('POST', '/api/open', req)
/** Found a secret in McLauncher: the server gives its reward (once). */
export const apiSecret = (id: string) => call<{ item: string; fresh: boolean }>('POST', '/api/secret', { id })
export const apiEquip = (slot: string, item: string | null) => call<Record<string, string>>('POST', '/api/equip', { slot, item })
export const apiTicket = (modpack: string) =>
  call<{ v: number; uuid: string; issued: number; modpack: string; sig: string }>('POST', '/api/ticket', { modpack })

export const apiGrant = (player: string, caseId: string, count: number) =>
  call<{ player: string; bonus: Record<string, number> }>('POST', '/api/admin/grant', { player, case: caseId, count })
export const apiGive = (player: string, item: string) =>
  call<{ player: string; item: string }>('POST', '/api/admin/give', { player, item })

/** Tell the server McLauncher caught someone changing the game's files. The server pauses this account. */
export const apiReport = (reason: string) => call<{ paused: boolean }>('POST', '/api/report', { reason: reason.slice(0, 400) })
export const apiPaused = () =>
  call<{ players: Array<{ name: string; reason: string; at: number }> }>('GET', '/api/admin/paused').then((r) => r.players)
export const apiUnpause = (player: string) => call<{ player: string }>('POST', '/api/admin/unpause', { player })
