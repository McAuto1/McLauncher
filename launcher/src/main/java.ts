import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { download, exists, getJson, pool } from './net'

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const JAVA_INDEX =
  'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'

interface VersionJson { javaVersion?: { component: string; majorVersion: number } }
type RuntimeFiles = Record<string, { type: 'file' | 'directory' | 'link'; downloads?: { raw: { url: string; sha1: string } } }>

/** Read the vanilla version json to learn which Java runtime Mojang wants. */
export async function javaComponent(mcVersion: string): Promise<string> {
  const manifest = await getJson<{ versions: { id: string; url: string }[] }>(VERSION_MANIFEST)
  const entry = manifest.versions.find((v) => v.id === mcVersion)
  if (!entry) throw new Error(`Minecraft ${mcVersion} not found in Mojang's version list.`)
  const vj = await getJson<VersionJson>(entry.url)
  return vj.javaVersion?.component ?? 'java-runtime-delta'
}

/**
 * Download Mojang's own Java build into <root>/runtime/<component>.
 * Players never need to install Java themselves.
 */
export async function ensureJava(root: string, component: string, onProgress: (pct: number) => void): Promise<string> {
  const dir = join(root, 'runtime', component)
  const javaw = join(dir, 'bin', 'javaw.exe')
  if (await exists(join(dir, '.done')) && (await exists(javaw))) return javaw

  const index = await getJson<Record<string, Record<string, { manifest: { url: string } }[]>>>(JAVA_INDEX)
  const builds = index['windows-x64']?.[component]
  if (!builds?.length) throw new Error(`No Java runtime "${component}" for Windows.`)
  const { files } = await getJson<{ files: RuntimeFiles }>(builds[0].manifest.url)

  const entries = Object.entries(files)
  for (const [p, f] of entries) if (f.type === 'directory') await mkdir(join(dir, p), { recursive: true })
  const toGet = entries.filter(([, f]) => f.type === 'file' && f.downloads)
  let done = 0
  await pool(toGet, 8, async ([p, f]) => {
    await download(f.downloads!.raw.url, join(dir, p), f.downloads!.raw.sha1)
    onProgress(Math.round((++done / toGet.length) * 100))
  })
  await writeFile(join(dir, '.done'), new Date().toISOString())
  return javaw
}
