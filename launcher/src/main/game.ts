import { app } from 'electron'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { Client } from 'minecraft-launcher-core'
import { CONFIG, type LaunchStep, type Settings } from '../shared/config'
import { session } from './auth'
import { ensureJava, javaComponent } from './java'
import { syncModpack } from './modpack'
import { writeTicket } from './ticket'
import { exists, getJson } from './net'

export const rootDir = () => join(app.getPath('appData'), '.mclauncher')

type Report = (step: LaunchStep) => void
type Progress = (pct: number) => void

/** Fabric publishes a version json that "inherits" vanilla; MCLC merges them. */
async function ensureFabric(root: string, mc: string, loader: string): Promise<string> {
  const profile = await getJson<{ id: string }>(
    `https://meta.fabricmc.net/v2/versions/loader/${mc}/${loader}/profile/json`
  )
  const dir = join(root, 'versions', profile.id)
  const file = join(dir, `${profile.id}.json`)
  if (!(await exists(file))) {
    await mkdir(dir, { recursive: true })
    await writeFile(file, JSON.stringify(profile))
  }
  return profile.id
}

export async function launch(settings: Settings, report: Report, progress: Progress): Promise<Client> {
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
  const fabricId = await ensureFabric(root, sync.manifest.minecraft, sync.manifest.fabricLoader)
  report({ id: 'fabric', label: `Fabric ${sync.manifest.fabricLoader}`, state: 'ok' })

  await writeTicket(gameDir, mc.profile!.id, sync.manifest.version)
  report({ id: 'ticket', label: 'Join ticket ready', state: 'ok' })

  report({ id: 'start', label: 'Starting Minecraft…', state: 'run' })
  const client = new Client()
  client.on('progress', (e: { task: number; total: number }) => {
    if (e.total) progress(30 + Math.round((e.task / e.total) * 70))
  })
  client.on('debug', (e: string) => console.log('[mclc]', e))
  client.on('data', (e: string) => console.log('[mc]', e))

  await client.launch({
    root,
    authorization: mc.mclc() as never,
    version: { number: sync.manifest.minecraft, type: 'release', custom: fabricId },
    memory: { max: `${settings.ramMb}M`, min: '1024M' },
    javaPath,
    overrides: { gameDirectory: gameDir, detached: false },
    quickPlay: { type: 'multiplayer', identifier: `${CONFIG.serverAddress}:${CONFIG.serverPort}` }
  } as never)
  return client
}
