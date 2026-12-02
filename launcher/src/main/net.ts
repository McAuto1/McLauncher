import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function getJson<T>(url: string, timeoutMs = 30000): Promise<T> {
  const res = await fetch(url, { headers: { 'User-Agent': 'McLauncher' }, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return (await res.json()) as T
}

export async function sha1File(path: string): Promise<string | null> {
  try {
    return createHash('sha1').update(await readFile(path)).digest('hex')
  } catch {
    return null
  }
}

export async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true } catch { return false }
}

/** Download url to path. Skips if the file already has the right sha1. */
export async function download(url: string, path: string, sha1?: string): Promise<void> {
  if (sha1 && (await sha1File(path)) === sha1) return
  const res = await fetch(url, { headers: { 'User-Agent': 'McLauncher' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (sha1) {
    const got = createHash('sha1').update(buf).digest('hex')
    if (got !== sha1) throw new Error(`Bad checksum for ${url}`)
  }
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, buf)
}

/** Run tasks with a small concurrency limit. */
export async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  })
  await Promise.all(workers)
}
