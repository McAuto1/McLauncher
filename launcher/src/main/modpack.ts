import { join, relative, sep, basename, delimiter } from 'node:path'
import { readdir, rm, mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import { download, getFreshJson, sha1File } from './net'
import { fromCache } from './prefetch'

/** url is relative to the manifest, or a full address (resource packs come from their creator's official page). */
export interface ModpackFile { path: string; url: string; sha1: string; name?: string }
export interface Manifest {
  version: string
  minecraft: string
  fabricLoader: string
  /** Folders in the game folder that must stay empty: the player's own mods, resource packs and shaders. */
  managedFolders: string[]
  files: ModpackFile[]
}

export interface SyncResult { manifest: Manifest; downloaded: string[]; tampered: string[] }

/**
 * The forced modpack does not live in the game's mods folder. It lives in <root>/pack and Fabric loads it from there
 * (-Dfabric.addMods), so the game's own mods, resourcepacks and shaderpacks folders stay empty.
 */
export const packDir = (root: string) => join(root, 'pack')
const RECORD = 'installed.json'
const MANIFEST = 'manifest.json'
/** Files Windows or macOS drop into folders on their own. Never counted as anyone's mod. */
const IGNORED = new Set(['desktop.ini', 'thumbs.db', '.ds_store'])

async function walk(dir: string): Promise<string[]> {
  let out: string[] = []
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out = out.concat(await walk(p))
    else if (!IGNORED.has(e.name.toLowerCase())) out.push(p)
  }
  return out
}

const norm = (p: string) => p.split(sep).join('/')

export async function getManifest(manifestUrl: string): Promise<Manifest> {
  return getFreshJson<Manifest>(manifestUrl)
}

/** The last manifest McLauncher used, for the Mods tab when GitHub can't be reached. */
export async function lastManifest(root: string): Promise<Manifest | null> {
  try { return JSON.parse(await readFile(join(packDir(root), MANIFEST), 'utf8')) as Manifest } catch { return null }
}

/**
 * Empties the game folder's mods/resourcepacks/shaderpacks. The game folder belongs to McLauncher
 * (%APPDATA%\.mclauncher\instance, never .minecraft), so nothing there is the player's to keep.
 * Returns the files it removed, except copies of the modpack's own jars left from before the pack moved out of mods/.
 */
export async function clearManaged(gameDir: string, manifest: Manifest): Promise<string[]> {
  const ours = new Set(manifest.files.map((f) => f.sha1))
  const removed: string[] = []
  for (const folder of manifest.managedFolders) {
    const abs = join(gameDir, folder)
    await mkdir(abs, { recursive: true })
    for (const file of await walk(abs)) {
      const sha = await sha1File(file)
      await rm(file, { force: true })
      if (!sha || !ours.has(sha)) removed.push(norm(relative(gameDir, file)))
    }
  }
  return removed
}

/**
 * Makes <root>/pack match the manifest. Nobody but McLauncher writes there, so a file McLauncher didn't download,
 * or a file changed after it was downloaded, means someone tried to sneak a mod in: those come back in `tampered`.
 */
export async function syncPack(root: string, manifest: Manifest, manifestUrl: string): Promise<SyncResult> {
  const dir = packDir(root)
  await mkdir(dir, { recursive: true })
  let installed: Record<string, string> = {}
  try { installed = JSON.parse(await readFile(join(dir, RECORD), 'utf8')) } catch { /* first run */ }
  const wanted = new Map(manifest.files.map((f) => [f.path, f]))
  const tampered: string[] = []
  const downloaded: string[] = []

  for (const file of await walk(dir)) {
    const rel = norm(relative(dir, file))
    if (rel === RECORD || rel === MANIFEST) continue
    if (!(rel in installed)) {
      tampered.push(`${rel} (added)`)
      await rm(file, { force: true })
    } else if (!wanted.has(rel)) {
      await rm(file, { force: true }) // an older modpack version
      delete installed[rel]
    }
  }

  const base = new URL('.', manifestUrl)
  for (const f of manifest.files) {
    const target = join(dir, f.path)
    const local = await sha1File(target)
    if (local === f.sha1) continue
    if (local !== null && installed[f.path] && local !== installed[f.path]) tampered.push(`${f.path} (changed)`)
    // Downloaded in the background already? (see prefetch.ts)
    if (!(await fromCache(root, f.sha1, target))) await download(new URL(f.url, base).toString(), target, f.sha1)
    installed[f.path] = f.sha1
    downloaded.push(f.path)
  }

  await writeFile(join(dir, RECORD), JSON.stringify(installed, null, 1))
  await writeFile(join(dir, MANIFEST), JSON.stringify(manifest))
  return { manifest, downloaded, tampered }
}

/**
 * Puts the allowed resource packs (resourcepacks/ files of the manifest, already checked in <root>/pack) into the
 * game folder, and tells the companion mod which they are (config/mclauncher-packs.json). Its in-game Resource Packs
 * screen only offers these. Returns their pack ids ("file/<name>") for options.txt.
 */
export async function installPacks(root: string, gameDir: string, manifest: Manifest): Promise<string[]> {
  const packs = manifest.files.filter((f) => f.path.startsWith('resourcepacks/') && !f.path.slice(14).includes('/'))
  for (const f of packs) {
    const target = join(gameDir, f.path)
    await mkdir(join(gameDir, 'resourcepacks'), { recursive: true })
    if ((await sha1File(target)) !== f.sha1) await copyFile(join(packDir(root), f.path), target)
  }
  await mkdir(join(gameDir, 'config'), { recursive: true })
  await writeFile(join(gameDir, 'config', 'mclauncher-packs.json'), JSON.stringify({
    packs: packs.map((f) => ({ file: basename(f.path), name: f.name ?? basename(f.path).replace(/\.zip$/i, ''), sha1: f.sha1 }))
  }, null, 1))
  return packs.map((f) => `file/${basename(f.path)}`)
}

/** The -Dfabric.addMods value: every mod jar of the pack, separated like PATH. */
export function addModsArg(root: string, manifest: Manifest): string {
  return manifest.files.filter((f) => f.path.startsWith('mods/')).map((f) => join(packDir(root), f.path)).join(delimiter)
}

/** sha1 of every file in the folders the guard looks after (game folder's managed folders and the pack). */
async function snapshot(dirs: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const d of dirs) {
    for (const file of await walk(d)) {
      if (basename(file) === RECORD || basename(file) === MANIFEST) continue
      out.set(file, (await sha1File(file)) ?? 'unreadable')
    }
  }
  return out
}

/**
 * While the game runs, watch the mods/resourcepacks/shaderpacks folders and the pack.
 * Events alone mean nothing (Windows reports reads too): only a real added, removed or changed file counts.
 */
export async function guardFolders(dirs: string[], onTamper: (changes: string[]) => void): Promise<() => void> {
  const before = await snapshot(dirs)
  const watchers: FSWatcher[] = []
  let timer: NodeJS.Timeout | null = null
  let fired = false
  const check = async () => {
    if (fired) return
    const now = await snapshot(dirs)
    const changes: string[] = []
    for (const [f, sha] of now) {
      if (!before.has(f)) changes.push(`${basename(f)} (added)`)
      else if (before.get(f) !== sha) changes.push(`${basename(f)} (changed)`)
    }
    for (const f of before.keys()) if (!now.has(f)) changes.push(`${basename(f)} (removed)`)
    if (changes.length && !fired) {
      fired = true
      onTamper(changes)
    }
  }
  for (const d of dirs) {
    await mkdir(d, { recursive: true })
    try {
      watchers.push(watch(d, { recursive: true }, () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void check(), 1500)
      }))
    } catch { /* folder vanished: the next launch checks it again */ }
  }
  return () => {
    if (timer) clearTimeout(timer)
    watchers.forEach((w) => w.close())
  }
}
