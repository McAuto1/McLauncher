// TEMPORARY: server console in dev tools, for the test server on TickHosting. Remove before the season starts.
//
// Sends commands through the TickHosting panel API (Pterodactyl). The API key is never in the launcher: it is read
// from a file that only exists on the owner's PC, so for everyone else this does nothing.
//   - server-tick/.tick-api-key(.txt) in Documents\McLauncher (the repo), or
//   - tick-api-key.txt in the launcher's data folder, or
//   - the TICK_API_KEY environment variable.
import { app } from 'electron'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PANEL = 'https://tickhosting.com'
const SERVER = '447c6f2a'

async function apiKey(): Promise<string | null> {
  if (process.env.TICK_API_KEY?.trim()) return process.env.TICK_API_KEY.trim()
  const repo = join(homedir(), 'Documents', 'McLauncher', 'server-tick')
  for (const f of [join(repo, '.tick-api-key'), join(repo, '.tick-api-key.txt'), join(app.getPath('userData'), 'tick-api-key.txt')]) {
    try {
      const k = (await readFile(f, 'utf8')).trim()
      if (k) return k
    } catch { /* next */ }
  }
  return null
}

async function api(method: string, path: string, body?: unknown): Promise<string> {
  const key = await apiKey()
  if (!key) throw new Error('No TickHosting API key on this PC (server-tick/.tick-api-key.txt).')
  const res = await fetch(`${PANEL}/api/client/servers/${SERVER}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  })
  const text = await res.text()
  if (!res.ok) {
    let detail = text.slice(0, 200)
    try { detail = JSON.parse(text).errors?.[0]?.detail ?? detail } catch { /* not JSON */ }
    if (res.status === 409 && /suspend/i.test(detail)) throw new Error('The server is suspended. Renew it on tickhosting.com first.')
    if (res.status === 502 || /not running|offline/i.test(detail)) throw new Error('The server is off. Press Start and wait a minute.')
    throw new Error(`${res.status}: ${detail}`)
  }
  return text
}

export interface ConsoleResult { ok: boolean; error?: string; state?: string; lines?: string[] }

const wrap = async (fn: () => Promise<Omit<ConsoleResult, 'ok'>>): Promise<ConsoleResult> => {
  try { return { ok: true, ...(await fn()) } } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
}

async function tail(n = 40): Promise<string[]> {
  const log = await api('GET', `/files/contents?file=${encodeURIComponent('/logs/latest.log')}`)
  return log.split(/\r?\n/).filter(Boolean).slice(-n)
}

async function state(): Promise<string> {
  return JSON.parse(await api('GET', '/resources')).attributes.current_state
}

export const consoleAvailable = async (): Promise<boolean> => !!(await apiKey())

/** Server state (running, offline, starting...) and the last log lines. */
export const consoleStatus = () => wrap(async () => {
  const s = await state()
  return { state: s, lines: s === 'offline' ? [] : await tail().catch(() => []) }
})

/** Run a command as the server console (no leading slash needed), then return the newest log lines. */
export const consoleSend = (command: string) => wrap(async () => {
  const cmd = String(command).trim().replace(/^\//, '')
  if (!cmd) throw new Error('Type a command.')
  await api('POST', '/command', { command: cmd })
  await new Promise((r) => setTimeout(r, 1200))
  return { lines: await tail().catch(() => []) }
})

/** start | restart | stop */
export const consolePower = (signal: string) => wrap(async () => {
  if (!['start', 'restart', 'stop'].includes(signal)) throw new Error('Bad power signal.')
  await api('POST', '/power', { signal })
  return { state: signal === 'stop' ? 'stopping' : 'starting' }
})
