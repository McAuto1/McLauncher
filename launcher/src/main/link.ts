import { createServer, type Server } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * McLauncher DMs inside the game. While Minecraft runs, a tiny server on 127.0.0.1 (random port, random token in
 * config/mclauncher-link.json, deleted when the game closes) lets the companion mod pick up new DMs and send
 * replies. Replies go out through McLauncher's own chat sign-in (the renderer), never from the game.
 */
export interface LinkDm { from: string; name: string; body: string }
interface Item extends LinkDm { id: number }

let server: Server | null = null
let file = ''
let token = ''
let nextId = 1
const items: Item[] = []
let pending = new Map<number, (r: { ok: boolean; error?: string }) => void>()
let reqId = 1

/** Ask the renderer to send a DM. It answers through answerSend(). */
let sendDm: (req: { id: number; to: string; body: string }) => void = () => {}

export async function startLink(gameDir: string, onSend: typeof sendDm): Promise<void> {
  await stopLink()
  sendDm = onSend
  token = randomBytes(24).toString('hex')
  items.length = 0
  server = createServer((req, res) => {
    const reply = (code: number, body: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.headers['x-mcl-token'] !== token) return reply(403, { error: 'no' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'GET' && url.pathname === '/poll') {
      const after = Number(url.searchParams.get('after') ?? -1)
      const last = nextId - 1
      return reply(200, { last, items: after < 0 ? [] : items.filter((i) => i.id > after) })
    }
    if (req.method === 'POST' && url.pathname === '/send') {
      let raw = ''
      req.setEncoding('utf8')
      req.on('data', (c: string) => {
        raw += c
        if (raw.length > 8000) req.destroy()
      })
      req.on('end', () => {
        let body: { to?: unknown; body?: unknown }
        try { body = JSON.parse(raw) } catch { return reply(400, { ok: false, error: 'Bad request.' }) }
        const to = String(body.to ?? '')
        const text = String(body.body ?? '').trim().slice(0, 1000)
        if (!/^[0-9a-f-]{36}$/i.test(to) || !text) return reply(400, { ok: false, error: 'Bad request.' })
        const id = reqId++
        const timer = setTimeout(() => {
          pending.delete(id)
          reply(504, { ok: false, error: 'McLauncher didn’t answer.' })
        }, 10_000)
        pending.set(id, (r) => {
          clearTimeout(timer)
          reply(200, r)
        })
        sendDm({ id, to, body: text })
      })
      return
    }
    reply(404, { error: 'no' })
  })
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', () => resolve())
  })
  const port = (server.address() as { port: number }).port
  await mkdir(join(gameDir, 'config'), { recursive: true })
  file = join(gameDir, 'config', 'mclauncher-link.json')
  await writeFile(file, JSON.stringify({ port, token }))
}

/** A DM arrived in McLauncher: the game picks it up on its next poll. */
export function pushDm(dm: LinkDm): void {
  if (!server) return
  items.push({ id: nextId++, from: String(dm.from), name: String(dm.name).slice(0, 32), body: String(dm.body).slice(0, 1000) })
  if (items.length > 50) items.splice(0, items.length - 50)
}

export function answerSend(id: number, r: { ok: boolean; error?: string }): void {
  pending.get(id)?.(r)
  pending.delete(id)
}

export async function stopLink(): Promise<void> {
  for (const done of pending.values()) done({ ok: false, error: 'The game closed.' })
  pending = new Map()
  if (server) await new Promise<void>((r) => server!.close(() => r()))
  server = null
  if (file) await rm(file, { force: true }).catch(() => {})
  file = ''
}
