import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { download, sha1File } from './net'
import { getManifest, packDir, type Manifest } from './modpack'

/**
 * Downloads modpack updates in the background while McLauncher sits open, so Play starts right away.
 * Files go to <root>/cache/<sha1>, never into the pack itself: Play still checks and copies them in as usual
 * (a cached file only counts if its SHA-1 matches the manifest).
 */
export const cacheDir = (root: string) => join(root, 'cache')

let busy = false

export async function prefetch(root: string, manifestUrl: string, log: (line: string) => void): Promise<number> {
  if (busy) return 0
  busy = true
  try {
    const m = await getManifest(manifestUrl)
    const cache = cacheDir(root)
    await mkdir(cache, { recursive: true })
    const base = new URL('.', manifestUrl)
    let got = 0
    for (const f of m.files) {
      if ((await sha1File(join(packDir(root), f.path))) === f.sha1) continue
      const target = join(cache, f.sha1)
      if ((await sha1File(target)) === f.sha1) continue
      await download(new URL(f.url, base).toString(), target, f.sha1)
      got++
    }
    await prune(cache, m)
    if (got) log(`[launcher] Downloaded ${got} modpack file(s) for version ${m.version} in the background.`)
    return got
  } finally {
    busy = false
  }
}

/** Old cached files go once the manifest no longer has them. */
async function prune(cache: string, m: Manifest): Promise<void> {
  const keep = new Set(m.files.map((f) => f.sha1))
  for (const name of await readdir(cache).catch(() => [] as string[])) if (!keep.has(name)) await rm(join(cache, name), { force: true })
}

/** Copy a file from the cache if it is there and right. Returns false if it has to be downloaded. */
export async function fromCache(root: string, sha1: string, target: string): Promise<boolean> {
  const cached = join(cacheDir(root), sha1)
  if ((await sha1File(cached)) !== sha1) return false
  await mkdir(dirname(target), { recursive: true })
  await copyFile(cached, target)
  return (await sha1File(target)) === sha1
}
