import { app } from 'electron'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { Client } from 'minecraft-launcher-core'
import { CONFIG, type Content, type LaunchStep, type Settings } from '../shared/config'
import { session } from './auth'
import { ensureJava, javaComponent } from './java'
import { addModsArg, clearManaged, getManifest, guardFolders, installPacks, packDir, syncPack } from './modpack'
import { clearTicket, sanitizeOptions, writeAdvent, writeLook, writeServer, writeSplashes, writeTicket } from './ticket'
import { ApiError, apiMe, apiPing, apiReport, apiTicket } from './api'
import { getFreshJson, getJson } from './net'

export const rootDir = () => join(app.getPath('appData'), '.mclauncher')

type Report = (step: LaunchStep) => void

/** Someone changed McLauncher's own files or the game folder. The server has been told and pauses the account. */
export class Tampered extends Error {}

async function reportTamper(what: string, log: (line: string) => void): Promise<void> {
  log(`[guard] ${what}`)
  try { await apiReport(what) } catch (e) { log(`[guard] Couldn't reach the server: ${e instanceof Error ? e.message : e}`) }
}

/** Rewrites the advent file the companion mod reads. Called on Play and after every door, so the game stays current. */
export async function refreshAdvent(gameDir: string): Promise<void> {
  const [ping, me] = await Promise.all([apiPing(), apiMe()])
  await writeAdvent(gameDir, { firstDoor: ping.firstDoor, lastDoor: ping.lastDoor, zone: ping.zone, opened: Object.keys(me.doors) })
}

export interface Launched { client: Client; stopGuard: () => void; kill: () => void }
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

export async function launch(
  settings: Settings, report: Report, progress: Progress, log: (line: string) => void, onTamper: (changes: string[]) => void
): Promise<Launched> {
  const root = rootDir()
  const gameDir = join(root, 'instance')
  await mkdir(gameDir, { recursive: true })

  report({ id: 'auth', label: 'Checking your Microsoft account', state: 'run' })
  const mc = await session()
  report({ id: 'auth', label: `Signed in as ${mc.profile?.name}`, state: 'ok' })

  report({ id: 'mods', label: 'Checking modpack', state: 'run' })
  const manifest = await getManifest(CONFIG.manifestUrl)
  const removed = await clearManaged(gameDir, manifest)
  const sync = await syncPack(root, manifest, CONFIG.manifestUrl)
  // McLauncher's game folder is its own: nobody adds mods, resource packs or shaders there by hand.
  const tampered = [...sync.tampered, ...removed.map((r) => `${r} (added)`)]
  if (tampered.length) {
    const what = `McLauncher's game files were changed: ${tampered.join(', ')}`
    await reportTamper(what, log)
    throw new Tampered(`${what}. Your account is paused until an admin checks it.`)
  }
  const allowedPacks = await installPacks(root, gameDir, manifest)
  const count = manifest.files.filter((f) => f.path.startsWith('mods/')).length
  report({ id: 'mods', label: `Modpack ${manifest.version} · ${count} mods match`, state: 'ok' })

  report({ id: 'java', label: 'Getting Java', state: 'run' })
  const component = await javaComponent(manifest.minecraft)
  const javaPath = await ensureJava(root, component, (p) => progress(p * 0.3))
  report({ id: 'java', label: 'Java ready', state: 'ok' })

  report({ id: 'fabric', label: 'Preparing Fabric', state: 'run' })
  const fabricId = await ensureFabric(root, manifest.minecraft, manifest.fabricLoader, log)
  report({ id: 'fabric', label: `Fabric ${manifest.fabricLoader}`, state: 'ok' })

  const dropped = await sanitizeOptions(gameDir, allowedPacks)
  for (const p of dropped) report({ id: `rp-${p}`, label: `Resource pack turned off: ${p}`, state: 'warn' })

  report({ id: 'ticket', label: 'Getting your join ticket', state: 'run' })
  try {
    await writeTicket(gameDir, await apiTicket(manifest.version))
    report({ id: 'ticket', label: 'Join ticket ready', state: 'ok' })
  } catch (e) {
    await clearTicket(gameDir)
    if (e instanceof ApiError && e.status === 423) throw new Tampered(e.message)
    report({ id: 'ticket', label: `No join ticket: ${e instanceof Error ? e.message : e}`, state: 'warn' })
  }

  await writeServer(gameDir, CONFIG.serverName, `${CONFIG.serverAddress}:${CONFIG.serverPort}`)
  try {
    const content = await getFreshJson<Partial<Content>>(CONFIG.contentUrl)
    if (Array.isArray(content.splashes) && content.splashes.length) await writeSplashes(gameDir, content.splashes)
  } catch { /* keep last time's phrases (or the mod's own) */ }
  try {
    const me = await apiMe()
    await writeLook(gameDir, { base: CONFIG.cosmeticsUrl, uuid: me.uuid, equipped: me.equipped })
  } catch { /* the server sends everyone's look on join anyway */ }
  try { await refreshAdvent(gameDir) } catch { /* no advent toasts this time */ }

  // From here on nothing may change in these folders until the game closes (Fabric reads them right after Java starts).
  const stopGuard = await guardFolders(
    [...manifest.managedFolders.map((f) => join(gameDir, f)), packDir(root)],
    (changes) => {
      void reportTamper(`Files changed while the game was running: ${changes.join(', ')}`, log)
      onTamper(changes)
    })
  report({ id: 'start', label: 'Starting Minecraft…', state: 'run' })
  const client = new Client()
  client.on('progress', (e: { task: number; total: number }) => {
    if (e.total) progress(30 + Math.round((e.task / e.total) * 70))
  })
  client.on('debug', (e: string) => log(`[launcher] ${e}`))
  client.on('data', (e: string) => String(e).split(/\r?\n/).filter(Boolean).forEach(log))

  const started = client.launch({
    root,
    authorization: mc.mclc() as never,
    version: { number: manifest.minecraft, type: 'release', custom: fabricId },
    memory: { max: `${settings.ramMb}M`, min: '1024M' },
    // Trust the same certificates as Windows. Antivirus HTTPS scanning (Avast, AVG, Kaspersky...) adds its own
    // root there, and without this Minecraft can't reach Mojang's login servers on those PCs.
    // Fabric loads the modpack from McLauncher's own folder, not from the game's mods folder.
    // No attaching tools to the running game: blocks Java agents and debuggers loaded after start (cheat injectors).
    customArgs: [
      '-Djavax.net.ssl.trustStoreType=Windows-ROOT', `-Dfabric.addMods=${addModsArg(root, manifest)}`,
      '-XX:+DisableAttachMechanism', '-XX:-EnableDynamicAgentLoading'
    ],
    javaPath,
    // No quick play: the game opens on the title screen, where the La Gran Serie button joins the server.
    overrides: { gameDirectory: gameDir, detached: false }
  } as never) as Promise<unknown>
  let proc: { kill: () => boolean } | null
  try {
    proc = (await started) as { kill: () => boolean } | null
  } catch (e) {
    stopGuard()
    throw e
  }
  return { client, stopGuard, kill: () => void proc?.kill() }
}
