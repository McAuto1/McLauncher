import { app } from 'electron'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, normalize } from 'node:path'
import { CONFIG, type Catalog } from '../shared/config'
import { apiCatalog } from './api'

/**
 * Cosmetics art for the renderer, served as mlmedia://cosmetics/<path>.
 * Order: fresh cache → GitHub (then cache it) → stale cache → the copy bundled with McLauncher.
 */
const bundledDir = () =>
  app.isPackaged ? join(process.resourcesPath, 'cosmetics') : join(app.getAppPath(), '..', 'modpack', 'cosmetics')
const cacheDir = () => join(app.getPath('userData'), 'cosmetics-cache')
const FRESH_MS = 30 * 60_000
const TYPES: Record<string, string> = { '.png': 'image/png', '.json': 'application/json', '.jpg': 'image/jpeg' }

const safe = (p: string) => /^[a-z0-9_\-/.]+$/i.test(p) && !p.includes('..') && !p.startsWith('/')

async function cached(path: string): Promise<{ data: Buffer; fresh: boolean } | null> {
  const file = join(cacheDir(), path)
  try {
    const s = await stat(file)
    return { data: await readFile(file), fresh: Date.now() - s.mtimeMs < FRESH_MS }
  } catch {
    return null
  }
}

async function remote(path: string): Promise<Buffer | null> {
  if (CONFIG.cosmeticsUrl.includes('CHANGE_ME')) return null
  try {
    const res = await fetch(CONFIG.cosmeticsUrl + path, { headers: { 'User-Agent': 'McLauncher' }, signal: AbortSignal.timeout(10000) })
    if (!res.ok) return null
    const data = Buffer.from(await res.arrayBuffer())
    const file = join(cacheDir(), path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
    return data
  } catch {
    return null
  }
}

async function bundled(path: string): Promise<Buffer | null> {
  const root = normalize(bundledDir())
  const file = normalize(join(root, path))
  if (!file.startsWith(root)) return null
  try { return await readFile(file) } catch { return null }
}

export async function cosmeticFile(path: string): Promise<Buffer | null> {
  if (!safe(path)) return null
  // Running from source (npx electron .): show the art in modpack/cosmetics first, so new capes can be checked before they're pushed.
  if (!app.isPackaged) {
    const local = await bundled(path)
    if (local) return local
  }
  const c = await cached(path)
  if (c?.fresh) return c.data
  return (await remote(path)) ?? c?.data ?? (await bundled(path))
}

export async function cosmeticsResponse(path: string): Promise<Response> {
  const data = await cosmeticFile(path)
  if (!data) return new Response('Not found', { status: 404 })
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase()
  // CORS header: the 3D previews load capes and hats as WebGL textures (crossOrigin), which needs it.
  return new Response(new Uint8Array(data), {
    headers: { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*' }
  })
}

/** The server's catalog wins (it is what cases roll from). Then GitHub, then the bundled copy. */
export async function loadCatalog(): Promise<Catalog | null> {
  // Running from source with MCL_LOCAL_CATALOG=1: use modpack/cosmetics/catalog.json, to try items before pushing.
  const local = !app.isPackaged && process.env.MCL_LOCAL_CATALOG === '1'
  try {
    if (local) throw new Error('local catalog')
    return (await apiCatalog()) as Catalog
  } catch {
    const data = await cosmeticFile('catalog.json')
    try { return data ? (JSON.parse(data.toString('utf8')) as Catalog) : null } catch { return null }
  }
}
