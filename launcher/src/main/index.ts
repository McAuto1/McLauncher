import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { autoUpdater } from 'electron-updater'
import { CONFIG, DEFAULT_SETTINGS, type Content, type Settings } from '../shared/config'
import { DEFAULT_CONTENT } from '../shared/defaultContent'
import { login, logout, restore } from './auth'
import { launch, rootDir } from './game'
import { pingServer } from './status'
import { getJson } from './net'

let win: BrowserWindow | null = null
let running = false

const settingsFile = () => join(app.getPath('userData'), 'settings.json')

async function loadSettings(): Promise<Settings> {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(settingsFile(), 'utf8')) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1100,
    height: 680,
    minWidth: 960,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0e2a3d',
    title: 'McLauncher',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))

  // Dev only: MCL_SCREENSHOT=out.png [MCL_SCREENSHOT_JS=...] saves a picture of the window and quits.
  const shot = process.env.MCL_SCREENSHOT
  if (shot && !app.isPackaged) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.MCL_SCREENSHOT_JS) await win!.webContents.executeJavaScript(process.env.MCL_SCREENSHOT_JS)
      await new Promise((r) => setTimeout(r, 800))
      await writeFile(shot, (await win!.capturePage()).toPNG())
      app.quit()
    }, 2500))
  }
}

const send = (channel: string, data: unknown) => win?.webContents.send(channel, data)
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

ipcMain.handle('win:minimize', () => win?.minimize())
ipcMain.handle('win:close', () => win?.close())
ipcMain.handle('config', () => ({
  serverName: CONFIG.serverName,
  minecraft: CONFIG.minecraft,
  fabricLoader: CONFIG.fabricLoader,
  christmas: CONFIG.christmas,
  version: app.getVersion()
}))

ipcMain.handle('account:restore', () => restore())
ipcMain.handle('account:login', async () => {
  try { return { ok: true, account: await login() } } catch (e) { return { ok: false, error: errMsg(e) } }
})
ipcMain.handle('account:logout', () => logout())

ipcMain.handle('server:status', () => pingServer(CONFIG.serverAddress, CONFIG.serverPort))

ipcMain.handle('content', async (): Promise<Content> => {
  try { return { ...DEFAULT_CONTENT, ...(await getJson<Partial<Content>>(CONFIG.contentUrl)) } } catch { return DEFAULT_CONTENT }
})

ipcMain.handle('settings:get', () => loadSettings())
ipcMain.handle('settings:set', async (_e, s: Settings) => {
  await writeFile(settingsFile(), JSON.stringify({ ...DEFAULT_SETTINGS, ...s }, null, 2))
})
ipcMain.handle('folder:open', () => shell.openPath(join(rootDir(), 'instance')))

ipcMain.handle('game:launch', async () => {
  if (running) return { ok: false, error: 'Minecraft is already running.' }
  running = true
  try {
    const settings = await loadSettings()
    const client = await launch(settings, (s) => send('launch:step', s), (p) => send('launch:progress', p))
    client.on('close', (code: number) => {
      running = false
      send('launch:closed', code)
      if (settings.closeOnLaunch) app.quit()
      else win?.show()
    })
    send('launch:started', null)
    if (settings.closeOnLaunch) win?.hide()
    return { ok: true }
  } catch (e) {
    running = false
    return { ok: false, error: errMsg(e) }
  }
})

app.whenReady().then(() => {
  createWindow()
  if (app.isPackaged) {
    autoUpdater.on('update-downloaded', () => send('update:ready', null))
    autoUpdater.checkForUpdates().catch(() => {})
  }
})
ipcMain.handle('update:install', () => autoUpdater.quitAndInstall())

app.on('window-all-closed', () => app.quit())
