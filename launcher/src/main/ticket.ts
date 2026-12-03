import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * The join ticket. The server's API signs it (only the server knows the secret),
 * McLauncher drops it where the companion mod reads it, the Paper plugin checks it on join.
 */
export async function writeTicket(gameDir: string, ticket: object): Promise<void> {
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mclauncher-ticket.json'), JSON.stringify(ticket))
}

/** Where the title screen's La Gran Serie button connects. The address never shows in the game. */
export async function writeServer(gameDir: string, name: string, address: string): Promise<void> {
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mclauncher-server.json'), JSON.stringify({ name, address }))
}

/** The title screen phrases (content.json "splashes"). The companion mod picks one; a click picks another. */
export async function writeSplashes(gameDir: string, splashes: string[]): Promise<void> {
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mclauncher-splashes.json'), JSON.stringify(splashes.filter((s) => typeof s === 'string' && s.trim()).slice(0, 500)))
}

/** Your own equipped items, so the companion mod shows them even before the server sends everyone's. */
export async function writeLook(gameDir: string, look: { base: string; uuid: string; equipped: object }): Promise<void> {
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mclauncher-cosmetics.json'), JSON.stringify(look))
}

/** The advent calendar and the doors already opened, for the companion mod's "door ready" toasts. */
export async function writeAdvent(gameDir: string, advent: { firstDoor: string; lastDoor: string; zone?: string; opened: string[] }): Promise<void> {
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mclauncher-advent.json'), JSON.stringify(advent))
}

export async function clearTicket(gameDir: string): Promise<void> {
  await rm(join(gameDir, 'config', 'mclauncher-ticket.json'), { force: true })
}

/**
 * Server pack only: drop every resource pack that comes from a file from options.txt,
 * so the game starts with just the built-in packs (the server's pack is added when you join).
 */
export async function sanitizeOptions(gameDir: string, allowed: string[] = []): Promise<string[]> {
  const file = join(gameDir, 'options.txt')
  let text: string
  try { text = await readFile(file, 'utf8') } catch { return [] }
  const dropped: string[] = []
  const out = text.split(/\r?\n/).map((line) => {
    const m = /^(resourcePacks|incompatibleResourcePacks):(.*)$/.exec(line)
    if (!m) return line
    let packs: string[]
    try { packs = JSON.parse(m[2]) } catch { return `${m[1]}:[]` }
    const keep = packs.filter((p) => {
      const ok = typeof p === 'string' && (!p.startsWith('file/') || allowed.includes(p))
      if (!ok) dropped.push(String(p).replace(/^file\//, ''))
      return ok
    })
    return `${m[1]}:${JSON.stringify(keep)}`
  })
  if (dropped.length) await writeFile(file, out.join('\n'))
  return dropped
}
