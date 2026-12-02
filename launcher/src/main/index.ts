import { app, BrowserWindow, clipboard, ipcMain, net, protocol, shell } from 'electron'
import { basename, extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { autoUpdater } from 'electron-updater'
import { CONFIG, DEFAULT_SETTINGS, type Content, type ModEntry, type Result, type Settings, type Track } from '../shared/config'
import { DEFAULT_CONTENT } from '../shared/defaultContent'
import { login, logout, restore } from './auth'
import { launch, rootDir } from './game'
import { pingServer } from './status'
import { getJson, sha1File } from './net'
import { syncModpack, type Manifest } from './modpack'
import { sanitizeOptions } from './ticket'
import { apiEquip, apiGive, apiGrant, apiMe, apiOpen, apiPing, apiPlayers, forgetApiSession } from './api'
import { cosmeticsResponse, loadCatalog } from './cosmetics'
import { mcSongFile, mcTracks } from './mcmusic'

let win: BrowserWindow | null = null
let running = false
const gameLog: string[] = []

const settingsFile = () => join(app.getPath('userData'), 'settings.json')
const musicDir = () => (app.isPackaged ? join(process.resourcesPath, 'music') : join(app.getAppPath(), 'resources', 'music'))
const AUDIO = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.flac', '.opus'])

protocol.registerSchemesAsPrivileged([
  { scheme: 'mlmedia', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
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
      autoplayPolicy: 'no-user-gesture-required'
    }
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
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

function pushLog(line: string): void {
  gameLog.push(line)
  if (gameLog.length > 3000) gameLog.splice(0, gameLog.length - 3000)
  send('game:log', line)
}

ipcMain.handle('win:minimize', () => win?.minimize())
ipcMain.handle('win:maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()))
ipcMain.handle('win:close', () => win?.close())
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
  try { return { ...DEFAULT_CONTENT, ...(await getJson<Partial<Content>>(CONFIG.contentUrl)) } } catch { return DEFAULT_CONTENT }
})

const KNOWN_MODS: Record<string, string> = { 'fabric-api': 'Fabric API', 'mclauncher-companion': 'McLauncher Companion' }

/** What the forced modpack contains, and whether the files on this PC match it byte for byte. */
ipcMain.handle('modpack:list', async (): Promise<{ ok: boolean; version?: string; minecraft?: string; loader?: string; mods: ModEntry[] }> => {
  try {
    const gameDir = join(rootDir(), 'instance')
    const m = await getJson<Manifest>(CONFIG.manifestUrl).catch(async () =>
      JSON.parse(await readFile(join(gameDir, 'mclauncher-manifest.json'), 'utf8')) as Manifest)
    const mods = await Promise.all(m.files.filter((f) => f.path.startsWith('mods/')).map(async (f) => {
      const file = basename(f.path, '.jar')
      const cut = file.search(/-\d/)
      const id = cut > 0 ? file.slice(0, cut) : file
      const local = await sha1File(join(gameDir, f.path))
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
    const r = await syncModpack(gameDir, CONFIG.manifestUrl)
    const packs = await sanitizeOptions(gameDir)
    return { ok: true, data: { version: r.manifest.version, removed: r.removed, downloaded: r.downloaded, packs } }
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
ipcMain.handle('api:open', wrap((req: { door: string } | { bonus: string }) => apiOpen(req)))
ipcMain.handle('api:equip', wrap((slot: string, item: string | null) => apiEquip(slot, item)))
ipcMain.handle('api:grant', wrap((player: string, caseId: string, count: number) => apiGrant(player, caseId, count)))
ipcMain.handle('api:give', wrap((player: string, item: string) => apiGive(player, item)))
ipcMain.handle('cosmetics:catalog', () => loadCatalog())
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
  await writeFile(settingsFile(), JSON.stringify({ ...DEFAULT_SETTINGS, ...s }, null, 2))
})
ipcMain.handle('folder:open', () => shell.openPath(join(rootDir(), 'instance')))
ipcMain.handle('folder:logs', () => shell.openPath(join(rootDir(), 'instance', 'logs')))
ipcMain.handle('log:get', () => gameLog)

ipcMain.handle('game:launch', async () => {
  if (running) return { ok: false, error: 'Minecraft is already running.' }
  running = true
  gameLog.length = 0
  try {
    const settings = await loadSettings()
    const client = await launch(settings, (s) => send('launch:step', s), (p) => send('launch:progress', p), pushLog)
    client.on('close', (code: number) => {
      running = false
      send('launch:closed', code)
      if (settings.closeOnLaunch && code === 0) app.quit()
      else win?.show()
    })
    send('launch:started', null)
    if (settings.closeOnLaunch) win?.hide()
    return { ok: true }
  } catch (e) {
    running = false
    pushLog(`[launcher] ${errMsg(e)}`)
    return { ok: false, error: errMsg(e) }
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
    const file = normalize(join(musicDir(), path))
    if (!file.startsWith(normalize(musicDir()))) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  createWindow()
  startUpdater()
})

/**
 * Checks GitHub Releases every few minutes while McLauncher is open and downloads new versions right away.
 * Installing waits for the player to press "Restart", and never happens while Minecraft is running.
 */
function startUpdater(): void {
  if (!app.isPackaged) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => send('update:downloading', info.version))
  autoUpdater.on('update-downloaded', (info) => send('update:ready', info.version))
  autoUpdater.on('error', () => {})
  const check = () => { autoUpdater.checkForUpdates().catch(() => {}) }
  check()
  setInterval(check, CONFIG.updateCheckMinutes * 60_000)
}
ipcMain.handle('update:install', () => {
  if (running) return { ok: false, error: 'Close Minecraft first, then restart McLauncher to update.' }
  autoUpdater.quitAndInstall()
  return { ok: true }
})

app.on('window-all-closed', () => app.quit())
