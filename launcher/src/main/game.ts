import { app } from 'electron'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { Client } from 'minecraft-launcher-core'
import { CONFIG, type LaunchStep, type Settings } from '../shared/config'
import { session } from './auth'
import { ensureJava, javaComponent } from './java'
import { syncModpack } from './modpack'
import { clearTicket, sanitizeOptions, writeTicket } from './ticket'
import { apiTicket } from './api'
import { getJson } from './net'

export const rootDir = () => join(app.getPath('appData'), '.mclauncher')

type Report = (step: LaunchStep) => void
type Progress = (pct: number) => void

type FabricProfile = { id: string; libraries: { name: string; url?: string }[] }

/**
 * Fabric publishes a version json that "inherits" vanilla; MCLC merges them.
 * If Fabric's servers can't be reached (Spain blocks some Cloudflare IPs during football matches),
 * use the copy of the loader and its libraries that lives next to the modpack on GitHub.
 */
async function ensureFabric(root: string, mc: string, loader: string, log: (line: string) => void): Promise<string> {
  let profile: FabricProfile
  try {
    profile = await getJson<FabricProfile>(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${loader}/profile/json`, 15000)
  } catch (e) {
    log(`[launcher] Fabric's servers didn't answer (${e instanceof Error ? e.message : e}). Using McLauncher's copy.`)
    const mirror = new URL('fabric/', CONFIG.manifestUrl)
    profile = await getJson<FabricProfile>(new URL('profile.json', mirror).toString())
    const libraries = new URL('libraries/', mirror).toString()
    for (const lib of profile.libraries) lib.url = libraries
  }
  const dir = join(root, 'versions', profile.id)
  // Always rewrite it, so nobody can sneak extra JVM arguments (like a Java agent) into it.
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${profile.id}.json`), JSON.stringify(profile))
  return profile.id
}

export async function launch(settings: Settings, report: Report, progress: Progress, log: (line: string) => void): Promise<Client> {
  const root = rootDir()
  const gameDir = join(root, 'instance')
  await mkdir(gameDir, { recursive: true })

  report({ id: 'auth', label: 'Checking your Microsoft account', state: 'run' })
  const mc = await session()
  report({ id: 'auth', label: `Signed in as ${mc.profile?.name}`, state: 'ok' })

  report({ id: 'mods', label: 'Checking modpack', state: 'run' })
  const sync = await syncModpack(gameDir, CONFIG.manifestUrl)
  const count = sync.manifest.files.filter((f) => f.path.startsWith('mods/')).length
  report({ id: 'mods', label: `Modpack ${sync.manifest.version} · ${count} mods match`, state: 'ok' })
  for (const r of sync.removed) report({ id: `rm-${r}`, label: `Extra file removed: ${r}`, state: 'warn' })

  report({ id: 'java', label: 'Getting Java', state: 'run' })
  const component = await javaComponent(sync.manifest.minecraft)
  const javaPath = await ensureJava(root, component, (p) => progress(p * 0.3))
  report({ id: 'java', label: 'Java ready', state: 'ok' })

  report({ id: 'fabric', label: 'Preparing Fabric', state: 'run' })
  const fabricId = await ensureFabric(root, sync.manifest.minecraft, sync.manifest.fabricLoader, log)
  report({ id: 'fabric', label: `Fabric ${sync.manifest.fabricLoader}`, state: 'ok' })

  const dropped = await sanitizeOptions(gameDir)
  for (const p of dropped) report({ id: `rp-${p}`, label: `Resource pack turned off: ${p}`, state: 'warn' })

  report({ id: 'ticket', label: 'Getting your join ticket', state: 'run' })
  try {
    await writeTicket(gameDir, await apiTicket(sync.manifest.version))
    report({ id: 'ticket', label: 'Join ticket ready', state: 'ok' })
  } catch (e) {
    await clearTicket(gameDir)
    report({ id: 'ticket', label: `No join ticket: ${e instanceof Error ? e.message : e}`, state: 'warn' })
  }

  report({ id: 'start', label: 'Starting Minecraft…', state: 'run' })
  const client = new Client()
  client.on('progress', (e: { task: number; total: number }) => {
    if (e.total) progress(30 + Math.round((e.task / e.total) * 70))
  })
  client.on('debug', (e: string) => log(`[launcher] ${e}`))
  client.on('data', (e: string) => String(e).split(/\r?\n/).filter(Boolean).forEach(log))

  await client.launch({
    root,
    authorization: mc.mclc() as never,
    version: { number: sync.manifest.minecraft, type: 'release', custom: fabricId },
    memory: { max: `${settings.ramMb}M`, min: '1024M' },
    // Trust the same certificates as Windows. Antivirus HTTPS scanning (Avast, AVG, Kaspersky...) adds its own
    // root there, and without this Minecraft can't reach Mojang's login servers on those PCs.
    customArgs: ['-Djavax.net.ssl.trustStoreType=Windows-ROOT'],
    javaPath,
    overrides: { gameDirectory: gameDir, detached: false },
    quickPlay: { type: 'multiplayer', identifier: `${CONFIG.serverAddress}:${CONFIG.serverPort}` }
  } as never)
  return client
}
