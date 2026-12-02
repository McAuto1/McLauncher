import { app } from 'electron'
import { join } from 'node:path'
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { CONFIG, LAUNCHER_SONGS, type Track } from '../shared/config'
import { download, getJson } from './net'

/**
 * The launcher's songs come from Minecraft's own game files (the same ones the game downloads from Mojang),
 * so McLauncher never ships any music itself. Files land in the normal assets folder and get reused by the game.
 */

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const RESOURCES = 'https://resources.download.minecraft.net'

type AssetObjects = Record<string, { hash: string; size: number }>

const assetsDir = () => join(app.getPath('appData'), '.mclauncher', 'assets')
/** The official launcher's folder: if the player already has the file there, no download needed. */
const officialAssets = () => join(app.getPath('appData'), '.minecraft', 'assets')

let objects: AssetObjects | null = null

async function sizeOf(path: string): Promise<number> {
  try { return (await stat(path)).size } catch { return -1 }
}

async function readJson<T>(path: string): Promise<T | null> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T } catch { return null }
}

async function loadIndex(): Promise<AssetObjects> {
  if (objects) return objects
  type VersionJson = { assetIndex: { id: string; url: string } }
  const mc = CONFIG.minecraft
  const local =
    (await readJson<VersionJson>(join(app.getPath('appData'), '.mclauncher', 'versions', mc, `${mc}.json`))) ??
    (await readJson<VersionJson>(join(app.getPath('appData'), '.minecraft', 'versions', mc, `${mc}.json`)))
  let ai = local?.assetIndex
  if (!ai) {
    const list = await getJson<{ versions: { id: string; url: string }[] }>(VERSION_MANIFEST)
    const entry = list.versions.find((v) => v.id === mc)
    if (!entry) throw new Error(`Minecraft ${mc} not found`)
    ai = (await getJson<VersionJson>(entry.url)).assetIndex
  }
  const file = join(assetsDir(), 'indexes', `${ai.id}.json`)
  let index = (await readJson<{ objects: AssetObjects }>(file)) ?? (await readJson<{ objects: AssetObjects }>(join(officialAssets(), 'indexes', `${ai.id}.json`)))
  if (!index) {
    index = await getJson<{ objects: AssetObjects }>(ai.url)
    await mkdir(join(assetsDir(), 'indexes'), { recursive: true })
    await writeFile(file, JSON.stringify(index))
  }
  objects = index.objects
  return objects
}

const keyOf = (sound: string) => `minecraft/sounds/${sound}.ogg`

export async function mcTracks(): Promise<Track[]> {
  const index = await loadIndex()
  return LAUNCHER_SONGS.filter((s) => index[keyOf(s.sound)]).map((s) => ({
    title: s.title,
    url: `mlmedia://mc/${encodeURIComponent(s.sound)}`
  }))
}

/** Path to the song on disk, downloading it from Mojang first if needed. Only songs on the launcher list. */
export async function mcSongFile(sound: string): Promise<string | null> {
  if (!LAUNCHER_SONGS.some((s) => s.sound === sound)) return null
  const obj = (await loadIndex())[keyOf(sound)]
  if (!obj) return null
  const rel = join('objects', obj.hash.slice(0, 2), obj.hash)
  for (const base of [assetsDir(), officialAssets()]) {
    if ((await sizeOf(join(base, rel))) === obj.size) return join(base, rel)
  }
  const target = join(assetsDir(), rel)
  await download(`${RESOURCES}/${obj.hash.slice(0, 2)}/${obj.hash}`, target, obj.hash)
  return target
}
