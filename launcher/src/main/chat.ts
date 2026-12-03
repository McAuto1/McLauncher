import { CONFIG } from '../shared/config'
import { session } from './auth'

/**
 * Chat sign-in. Same idea as joining a Minecraft server: we tell Mojang we're "joining" a one-time code from the
 * chat service (Supabase function mc-auth), and it asks Mojang to confirm. The Minecraft token never leaves this PC.
 * Returns a Supabase session for the renderer's chat client.
 */
export interface ChatSession {
  access_token: string
  refresh_token: string
  expires_at: number
  profile: { id: string; mc_uuid: string; name: string; admin: boolean }
}

async function fn<T>(body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${CONFIG.chatUrl}/functions/v1/mc-auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.chatKey, 'User-Agent': 'McLauncher' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })
  } catch {
    throw new Error('Can’t reach the chat right now.')
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !data) throw new Error(data?.error ?? `Chat sign-in failed (HTTP ${res.status})`)
  return data
}

export async function chatSignIn(): Promise<ChatSession> {
  const mc = await session()
  if (!mc.profile) throw new Error('This account does not own Minecraft Java Edition.')
  const { serverId } = await fn<{ serverId: string }>({ step: 'start' })
  const join = await fetch('https://sessionserver.mojang.com/session/minecraft/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'McLauncher' },
    body: JSON.stringify({ accessToken: mc.mcToken, selectedProfile: mc.profile.id.replace(/-/g, ''), serverId }),
    signal: AbortSignal.timeout(12000)
  })
  if (!join.ok) throw new Error(`Mojang didn't accept the sign-in (HTTP ${join.status}). Try again in a minute.`)
  return fn<ChatSession>({ step: 'finish', name: mc.profile.name, serverId })
}
