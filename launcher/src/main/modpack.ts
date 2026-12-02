import { join, relative, sep } from 'node:path'
import { readdir, rm, mkdir, writeFile } from 'node:fs/promises'
import { download, getJson, sha1File } from './net'

export interface ModpackFile { path: string; url: string; sha1: string }
export interface Manifest {
  version: string
  minecraft: string
  fabricLoader: string
  /** Folders McLauncher owns. Anything in them that is not listed below gets deleted. */
  managedFolders: string[]
  files: ModpackFile[]
}

export interface SyncResult { manifest: Manifest; removed: string[]; downloaded: string[] }

async function walk(dir: string): Promise<string[]> {
  let out: string[] = []
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const p = join(dir, e.name)
    out = e.isDirectory() ? out.concat(await walk(p)) : out.concat(p)
  }
  return out
}

const norm = (p: string) => p.split(sep).join('/')

/**
 * Make the game folder match the manifest exactly:
 * wrong or missing files get re-downloaded, extra files get deleted.
 */
export async function syncModpack(gameDir: string, manifestUrl: string): Promise<SyncResult> {
  const manifest = await getJson<Manifest>(manifestUrl)
  const base = new URL('.', manifestUrl)
  const wanted = new Map(manifest.files.map((f) => [f.path, f]))
  const removed: string[] = []
  const downloaded: string[] = []

  for (const folder of manifest.managedFolders) {
    const abs = join(gameDir, folder)
    await mkdir(abs, { recursive: true })
    for (const file of await walk(abs)) {
      const rel = norm(relative(gameDir, file))
      if (!wanted.has(rel)) {
        await rm(file, { force: true })
        removed.push(rel)
      }
    }
  }

  for (const f of manifest.files) {
    const target = join(gameDir, f.path)
    if ((await sha1File(target)) !== f.sha1) {
      await download(new URL(f.url, base).toString(), target, f.sha1)
      downloaded.push(f.path)
    }
  }

  await writeFile(join(gameDir, 'mclauncher-modpack.txt'), `${manifest.version}\n`)
  // Last good manifest, so the Mods tab can still show the list when GitHub can't be reached.
  await writeFile(join(gameDir, 'mclauncher-manifest.json'), JSON.stringify(manifest))
  return { manifest, removed, downloaded }
}
