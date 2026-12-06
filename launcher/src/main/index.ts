import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, net, Notification, protocol, shell, Tray } from 'electron'
import { basename, extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createWriteStream, renameSync } from 'node:fs'
import { autoUpdater } from 'electron-updater'
import { CONFIG, DEFAULT_SETTINGS, type Content, type LaunchStep, type ModEntry, type Result, type Settings, type Track } from '../shared/config'
import { DEFAULT_CONTENT } from '../shared/defaultContent'
import { login, logout, restore } from './auth'
import { launch, refreshAdvent, rootDir, Tampered } from './game'
import { pingServer } from './status'
import { getFreshJson, getJson, sha1File } from './net'
import { clearManaged, getManifest, installPacks, lastManifest, packDir, syncPack, type Manifest } from './modpack'
import { sanitizeOptions } from './ticket'
import { apiEquip, apiGive, apiGrant, apiMe, apiOpen, apiPaused, apiPing, apiPlayers, apiReport, apiSecret, apiUnpause, forgetApiSession } from './api'
import { cosmeticsResponse, loadCatalog } from './cosmetics'
import { chatSignIn } from './chat'
import { mcSongFile, mcTracks } from './mcmusic'
import { answerSend, pushDm, startLink, stopLink, type LinkDm } from './link'
import { prefetch } from './prefetch'
import { ensureJava, javaComponent } from './java'
import { consoleAvailable, consolePower, consoleSend, consoleStatus } from './console'

let win: BrowserWindow | null = null
let running = false
let tray: Tray | null = null
/** Set when the player really means to quit (tray menu, update), so closing the window doesn't just hide it. */
let quitting = false

// One McLauncher at a time: opening it again brings the first one to the front.
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => showWindow())
app.setAppUserModelId('com.mcauto.mclauncher')

function showWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
const gameLog: string[] = []

const settingsFile = () => join(app.getPath('userData'), 'settings.json')
// Dev only: try an unpublished modpack from this PC (MCL_DEV_MANIFEST=http://localhost:8765/manifest.json).
if (!app.isPackaged && process.env.MCL_DEV_MANIFEST) (CONFIG as { manifestUrl: string }).manifestUrl = process.env.MCL_DEV_MANIFEST

const musicDir = () => (app.isPackaged ? join(process.resourcesPath, 'music') : join(app.getAppPath(), 'resources', 'music'))
const AUDIO = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.flac', '.opus'])

protocol.registerSchemesAsPrivileged([
  // corsEnabled + the Access-Control header on cosmetics: the 3D skin previews load capes and hats as WebGL textures.
  { scheme: 'mlmedia', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
])

async function loadSettings(): Promise<Settings> {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(settingsFile(), 'utf8')) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function createWindow(): void {
  const size = process.env.MCL_SIZE?.split('x').map(Number)
  win = new BrowserWindow({
    width: size?.[0] ?? 1240,
    height: size?.[1] ?? 780,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    show: false,
    backgroundColor: '#0b1630',
    title: 'McLauncher',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',
      // Keeps the server check and chat running while McLauncher sits in the tray, for the pop-ups.
      backgroundThrottling: false
    }
  })
  // With "keep running in the tray" on, the X hides McLauncher instead of quitting.
  win.on('close', (e) => {
    if (quitting || !tray) return
    e.preventDefault()
    win?.hide()
  })
  win.once('ready-to-show', () => win?.show())
  win.on('maximize', () => send('win:maximized', true))
  win.on('unmaximize', () => send('win:maximized', false))
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))

  // Dev only: MCL_SCREENSHOT=out.png [MCL_SCREENSHOT_JS=...] [MCL_SIZE=WxH] saves a picture of the window and quits.
  const shot = process.env.MCL_SCREENSHOT
  if (shot && !app.isPackaged) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.MCL_SCREENSHOT_JS) await win!.webContents.executeJavaScript(process.env.MCL_SCREENSHOT_JS)
      await new Promise((r) => setTimeout(r, Number(process.env.MCL_SCREENSHOT_WAIT ?? 1500)))
      await writeFile(shot, (await win!.capturePage()).toPNG())
      app.quit()
    }, 2500))
  }
}

const send = (channel: string, data: unknown) => win?.webContents.send(channel, data)

const iconPath = () => (app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources', 'icon.png'))

/** The tray icon (only while the setting is on): click opens McLauncher, right click has Open and Quit. */
function setTray(on: boolean): void {
  if (!on) {
    tray?.destroy()
    tray = null
    return
  }
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
  tray.setToolTip('McLauncher')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open McLauncher', click: () => showWindow() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('click', () => showWindow())
}

/** A Windows pop-up. Clicking it opens McLauncher at the right place (the renderer gets the tag back). */
ipcMain.handle('notify', (_e, n: { title: string; body: string; tag: string }) => {
  if (!Notification.isSupported()) return
  const note = new Notification({ title: String(n.title).slice(0, 120), body: String(n.body).slice(0, 300), icon: iconPath(), silent: false })
  note.on('click', () => {
    showWindow()
    send('notify:click', String(n.tag))
  })
  note.show()
})
ipcMain.handle('win:focused', () => !!win && win.isVisible() && win.isFocused())
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** McLauncher's own log file: %APPDATA%\McLauncher\launcher.log (last Play only, plus the one before as .old). */
const logFile = () => join(app.getPath('userData'), 'launcher.log')
let logStream: ReturnType<typeof createWriteStream> | null = null
function startLogFile(): void {
  logStream?.end()
  try { renameSync(logFile(), logFile() + '.old') } catch { /* first run */ }
  logStream = createWriteStream(logFile(), { flags: 'w' })
  logStream.write(`McLauncher ${app.getVersion()} - ${new Date().toISOString()}\n`)
}

function pushLog(line: string): void {
  logStream?.write(line + '\n')
  gameLog.push(line)
  if (gameLog.length > 3000) gameLog.splice(0, gameLog.length - 3000)
  send('game:log', line)
}

ipcMain.handle('win:minimize', () => win?.minimize())
ipcMain.handle('win:maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()))
ipcMain.handle('win:close', () => win?.close())
ipcMain.handle('app:quit', () => { quitting = true; app.quit() })
ipcMain.handle('config', () => ({
  serverName: CONFIG.serverName,
  minecraft: CONFIG.minecraft,
  fabricLoader: CONFIG.fabricLoader,
  christmas: CONFIG.christmas,
  updateCheckMinutes: CONFIG.updateCheckMinutes,
  version: app.getVersion()
}))

ipcMain.handle('account:restore', () => restore())
ipcMain.handle('account:login', async () => {
  try { return { ok: true, account: await login() } } catch (e) { return { ok: false, error: errMsg(e) } }
})
ipcMain.handle('account:logout', () => {
  forgetApiSession()
  return logout()
})

ipcMain.handle('server:status', () => pingServer(CONFIG.serverAddress, CONFIG.serverPort))

ipcMain.handle('content', async (): Promise<Content> => {
  try { return { ...DEFAULT_CONTENT, ...(await getFreshJson<Partial<Content>>(CONFIG.contentUrl)) } } catch { return DEFAULT_CONTENT }
})

const KNOWN_MODS: Record<string, string> = {
  'fabric-api': 'Fabric API', 'mclauncher-companion': 'McLauncher Companion', 'sodium-fabric': 'Sodium', 'lithium-fabric': 'Lithium',
  logical_zoom: 'Logical Zoom', 'appleskin-fabric': 'AppleSkin', 'MouseTweaks-fabric': 'Mouse Tweaks', 'shulkerboxtooltip-fabric': 'Shulker Box Tooltip',
  'entityculling-fabric': 'Entity Culling', 'ImmediatelyFast-Fabric': 'ImmediatelyFast', ferritecore: 'FerriteCore'
}

/** What the forced modpack contains, and whether the files on this PC match it byte for byte. */
ipcMain.handle('modpack:list', async (): Promise<{ ok: boolean; version?: string; minecraft?: string; loader?: string; mods: ModEntry[] }> => {
  try {
    const m: Manifest | null = await getManifest(CONFIG.manifestUrl).catch(() => lastManifest(rootDir()))
    if (!m) throw new Error('No modpack list yet')
    const mods = await Promise.all(m.files.filter((f) => f.path.startsWith('mods/')).map(async (f) => {
      const file = basename(f.path, '.jar')
      const cut = file.search(/-\d/)
      const id = cut > 0 ? file.slice(0, cut) : file
      const local = await sha1File(join(packDir(rootDir()), f.path))
      return {
        id,
        name: KNOWN_MODS[id] ?? id.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        version: cut > 0 ? file.slice(cut + 1) : '',
        path: f.path,
        sha1: f.sha1,
        ok: local === null ? null : local === f.sha1
      }
    }))
    return { ok: true, version: m.version, minecraft: m.minecraft, loader: m.fabricLoader, mods }
  } catch {
    return { ok: false, mods: [] }
  }
})

ipcMain.handle('modpack:verify', async (): Promise<Result<{ version: string; removed: string[]; downloaded: string[]; packs: string[] }>> => {
  if (running) return { ok: false, error: 'Close Minecraft first.' }
  try {
    const gameDir = join(rootDir(), 'instance')
    const m = await getManifest(CONFIG.manifestUrl)
    const removed = await clearManaged(gameDir, m)
    const r = await syncPack(rootDir(), m, CONFIG.manifestUrl)
    // Extra files in McLauncher's game folder count as tampering here too, so Verify can't be used to tidy them away.
    const changed = [...r.tampered, ...removed.map((x) => `${x} (added)`)]
    if (changed.length) {
      await apiReport(`McLauncher's game files were changed: ${changed.join(', ')}`).catch(() => undefined)
      return { ok: false, error: 'McLauncher’s game files were changed. Your account is paused until an admin checks it.' }
    }
    const packs = await sanitizeOptions(gameDir, await installPacks(rootDir(), gameDir, m))
    return { ok: true, data: { version: m.version, removed, downloaded: r.downloaded, packs } }
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  }
})


// ---- McLauncherGuard API: cases, items, cards ----
const wrap = <A extends unknown[], T>(fn: (...a: A) => Promise<T>) =>
  async (_e: unknown, ...a: A): Promise<Result<T>> => {
    try { return { ok: true, data: await fn(...a) } } catch (e) { return { ok: false, error: errMsg(e) } }
  }
ipcMain.handle('api:ping', wrap(() => apiPing()))
ipcMain.handle('api:me', wrap(() => apiMe()))
ipcMain.handle('api:players', wrap(() => apiPlayers()))
ipcMain.handle('api:open', wrap(async (req: { door: string } | { bonus: string }) => {
  const r = await apiOpen(req)
  // The game may be open: tell the companion mod this door is done, so it stops saying it's ready.
  if ('door' in req) refreshAdvent(join(rootDir(), 'instance')).catch(() => {})
  return r
}))
ipcMain.handle('api:equip', wrap((slot: string, item: string | null) => apiEquip(slot, item)))
ipcMain.handle('api:secret', wrap((id: string) => apiSecret(id)))
ipcMain.handle('api:grant', wrap((player: string, caseId: string, count: number) => apiGrant(player, caseId, count)))
ipcMain.handle('api:give', wrap((player: string, item: string) => apiGive(player, item)))
ipcMain.handle('api:paused', wrap(() => apiPaused()))
ipcMain.handle('chat:signIn', wrap(() => chatSignIn()))
ipcMain.handle('api:unpause', wrap((player: string) => apiUnpause(player)))
ipcMain.handle('cosmetics:catalog', () => loadCatalog())
// TEMPORARY server console (dev tools). Remove before the season starts.
ipcMain.handle('console:available', () => consoleAvailable())
ipcMain.handle('console:status', () => consoleStatus())
ipcMain.handle('console:send', (_e, cmd: string) => consoleSend(cmd))
ipcMain.handle('console:power', (_e, signal: string) => consolePower(signal))
ipcMain.handle('clipboard:write', (_e, text: string) => clipboard.writeText(String(text)))

ipcMain.handle('music:list', async (): Promise<Track[]> => {
  // McLauncher's own songs (resources/music) play first, then Minecraft's songs from the game files.
  const mc = await mcTracks().catch(() => [] as Track[])
  let own: Track[] = []
  try {
    const files = (await readdir(musicDir())).filter((f) => AUDIO.has(extname(f).toLowerCase())).sort()
    own = files.map((f) => ({ title: basename(f, extname(f)), url: `mlmedia://music/${encodeURIComponent(f)}`, first: true }))
  } catch {}
  return [...mc, ...own]
})

ipcMain.handle('settings:get', () => loadSettings())
ipcMain.handle('settings:set', async (_e, s: Settings) => {
  const next = { ...DEFAULT_SETTINGS, ...s }
  await writeFile(settingsFile(), JSON.stringify(next, null, 2))
  setTray(next.tray)
})

// ---- screenshots (instance/screenshots), for the Screenshots tab ----
const shotsDir = () => join(rootDir(), 'instance', 'screenshots')
const shotPath = (name: string) => {
  const f = normalize(join(shotsDir(), basename(String(name))))
  if (!f.startsWith(normalize(shotsDir())) || extname(f).toLowerCase() !== '.png') throw new Error('Not a screenshot')
  return f
}
ipcMain.handle('shots:list', async () => {
  let flags: { name: string; f3?: boolean; death?: boolean }[] = []
  try { flags = JSON.parse(await readFile(join(rootDir(), 'instance', 'config', 'mclauncher-shots.json'), 'utf8')) } catch { /* none yet */ }
  const byName = new Map(flags.map((f) => [f.name, f]))
  const names = (await readdir(shotsDir()).catch(() => [] as string[])).filter((n) => extname(n).toLowerCase() === '.png')
  const list = await Promise.all(names.map(async (name) => {
    const st = await stat(join(shotsDir(), name)).catch(() => null)
    const f = byName.get(name)
    return st ? { name, at: st.mtimeMs, size: st.size, f3: !!f?.f3, death: !!f?.death } : null
  }))
  return list.filter((x) => !!x).sort((a, b) => b!.at - a!.at)
})
ipcMain.handle('shots:open', (_e, name: string) => shell.openPath(shotPath(name)))
ipcMain.handle('shots:show', (_e, name: string) => shell.showItemInFolder(shotPath(name)))
ipcMain.handle('shots:trash', wrap(async (name: string) => { await shell.trashItem(shotPath(name)) }))
ipcMain.handle('shots:folder', async () => shell.openPath(shotsDir()))
/** A smaller JPEG copy for posting in chat (at most 1920 wide). */
ipcMain.handle('shots:jpeg', wrap(async (name: string) => {
  let img = nativeImage.createFromPath(shotPath(name))
  if (img.isEmpty()) throw new Error('Could not read the screenshot')
  if (img.getSize().width > 1920) img = img.resize({ width: 1920, quality: 'best' })
  return new Uint8Array(img.toJPEG(85))
}))

// ---- DMs in the game (see link.ts) ----
ipcMain.handle('link:push', (_e, dm: LinkDm) => pushDm(dm))
ipcMain.handle('link:result', (_e, id: number, r: { ok: boolean; error?: string }) => answerSend(id, r))

// ---- background modpack and Java download while McLauncher is open ----
async function backgroundDownload(): Promise<void> {
  const settings = await loadSettings()
  if (running || !settings.prefetch) return
  try {
    await prefetch(rootDir(), CONFIG.manifestUrl, pushLog)
    if (!running) await ensureJava(rootDir(), await javaComponent(CONFIG.minecraft), () => {})
  } catch (e) {
    pushLog(`[launcher] Background download failed (will try again): ${errMsg(e)}`)
  }
}
ipcMain.handle('folder:open', () => shell.openPath(join(rootDir(), 'instance')))
ipcMain.handle('folder:logs', () => shell.openPath(join(rootDir(), 'instance', 'logs')))
ipcMain.handle('log:get', () => gameLog)

ipcMain.handle('game:launch', async () => {
  if (running) return { ok: false, error: 'Minecraft is already running.' }
  if (updateBlocks()) return { ok: false, error: 'Update McLauncher first.', update: true }
  running = true
  gameLog.length = 0
  try {
    const settings = await loadSettings()
    startLogFile()
    const step = (s: LaunchStep) => {
      if (s.state !== 'run') pushLog(`[step] ${s.state}: ${s.label}`)
      send('launch:step', s)
    }
    let game: { kill: () => void } | null = null
    const launched = await launch(settings, step, (p) => send('launch:progress', p), pushLog, (changes) => {
      // Someone changed the mods or packs while the game ran: close it. The server pauses the account.
      game?.kill()
      send('guard:tampered', changes)
    })
    game = launched
    const client = launched.client
    await startLink(join(rootDir(), 'instance'), (req) => send('link:send', req)).catch((e) => pushLog(`[launcher] In-game DMs off: ${errMsg(e)}`))
    client.on('close', (code: number) => {
      launched.stopGuard()
      void stopLink()
      running = false
      send('launch:closed', code)
      if (settings.closeOnLaunch && code === 0) { quitting = true; app.quit() }
      else win?.show()
    })
    send('launch:started', null)
    if (settings.closeOnLaunch) win?.hide()
    return { ok: true }
  } catch (e) {
    running = false
    pushLog(`[launcher] ${errMsg(e)}`)
    return { ok: false, error: errMsg(e), paused: e instanceof Tampered }
  }
})

app.whenReady().then(() => {
  protocol.handle('mlmedia', (req) => {
    const url = new URL(req.url)
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    if (url.hostname === 'cosmetics') return cosmeticsResponse(path)
    if (url.hostname === 'mc') {
      return mcSongFile(path)
        .then((f) => (f ? net.fetch(pathToFileURL(f).toString()) : new Response('Not found', { status: 404 })))
        .catch(() => new Response('Not found', { status: 404 }))
    }
    if (url.hostname === 'shots') {
      try { return net.fetch(pathToFileURL(shotPath(path)).toString()) } catch { return new Response('Not found', { status: 404 }) }
    }
    const file = normalize(join(musicDir(), path))
    if (!file.startsWith(normalize(musicDir()))) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  createWindow()
  startUpdater()
  void loadSettings().then((s) => setTray(s.tray))
  setTimeout(() => void backgroundDownload(), 20_000)
  setInterval(() => void backgroundDownload(), 10 * 60_000)
})
app.on('before-quit', () => { quitting = true })

/**
 * Checks GitHub Releases every few minutes while McLauncher is open and downloads new versions right away.
 * A newer version is required: Play stays locked until the player installs it (it never closes a running game).
 * If GitHub can't be reached, Play stays open; the API still refuses join tickets to old versions.
 */
export type UpdateState =
  | { state: 'checking' | 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'failed'; version: string }
let update: UpdateState = { state: app.isPackaged ? 'checking' : 'none' }
const setUpdate = (u: UpdateState) => { update = u; send('update:state', u) }
const updateBlocks = () => update.state === 'downloading' || update.state === 'ready' || update.state === 'failed'

function startUpdater(): void {
  if (!app.isPackaged) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => setUpdate({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => {
    if (update.state === 'downloading') setUpdate({ ...update, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => setUpdate({ state: 'ready', version: info.version }))
  autoUpdater.on('update-not-available', () => { if (update.state === 'checking') setUpdate({ state: 'none' }) })
  autoUpdater.on('error', (e) => {
    pushLog(`[updater] ${errMsg(e)}`)
    // Knew about a new version but couldn't download it: keep Play locked and offer the download page.
    if (update.state === 'downloading') setUpdate({ state: 'failed', version: update.version })
    else if (update.state === 'checking') setUpdate({ state: 'none' })
  })
  const check = () => {
    if (update.state === 'ready' || update.state === 'downloading') return
    autoUpdater.checkForUpdates().catch(() => {})
  }
  check()
  setInterval(check, CONFIG.updateCheckMinutes * 60_000)
}
ipcMain.handle('update:state', () => update)
ipcMain.handle('update:install', () => {
  if (running) return { ok: false, error: 'Close Minecraft first, then restart McLauncher to update.' }
  if (update.state === 'failed') {
    shell.openExternal(`https://github.com/${CONFIG.updateRepo}/releases/latest`)
    return { ok: true }
  }
  if (update.state !== 'ready') return { ok: false, error: 'The update is still downloading.' }
  // Silent install, then McLauncher opens again by itself.
  quitting = true
  setImmediate(() => autoUpdater.quitAndInstall(true, true))
  return { ok: true }
})

app.on('window-all-closed', () => { if (!tray) app.quit() })
