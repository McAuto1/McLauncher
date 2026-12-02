import { app, safeStorage } from 'electron'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Auth, type Minecraft } from 'msmc'
import { CONFIG, type Account } from '../shared/config'

const tokenFile = () => join(app.getPath('userData'), 'account.bin')

let current: Minecraft | null = null

function newAuth(): Auth {
  if (CONFIG.azureClientId) {
    return new Auth({
      client_id: CONFIG.azureClientId,
      redirect: 'https://login.microsoftonline.com/common/oauth2/nativeclient',
      prompt: 'select_account'
    })
  }
  return new Auth('select_account')
}

async function saveRefresh(token: string): Promise<void> {
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(token) : Buffer.from(token)
  await writeFile(tokenFile(), data)
}

async function loadRefresh(): Promise<string | null> {
  try {
    const data = await readFile(tokenFile())
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(data) : data.toString()
  } catch {
    return null
  }
}

/** Skin as a data URL so the renderer never has to reach Mojang's texture server itself. */
async function skinDataUrl(mc: Minecraft): Promise<{ skin?: string; slim?: boolean }> {
  const active = mc.profile?.skins?.find((s) => s.state === 'ACTIVE') ?? mc.profile?.skins?.[0]
  if (!active) return {}
  try {
    const res = await fetch(active.url)
    if (!res.ok) return {}
    const b64 = Buffer.from(await res.arrayBuffer()).toString('base64')
    return { skin: `data:image/png;base64,${b64}`, slim: active.variant === 'SLIM' }
  } catch {
    return {}
  }
}

async function toAccount(mc: Minecraft): Promise<Account> {
  if (!mc.profile) throw new Error('This Microsoft account does not own Minecraft Java Edition.')
  return { name: mc.profile.name, uuid: mc.profile.id, ...(await skinDataUrl(mc)) }
}

export async function login(): Promise<Account> {
  const xbox = await newAuth().launch('electron', { width: 500, height: 650, resizable: false, title: 'Sign in to McLauncher' })
  const mc = await xbox.getMinecraft()
  if (mc.isDemo()) throw new Error('This account only has the Minecraft demo.')
  await saveRefresh(xbox.save())
  current = mc
  return toAccount(mc)
}

/** Try the saved account on startup. Returns null when the user must sign in again. */
export async function restore(): Promise<Account | null> {
  const token = await loadRefresh()
  if (!token) return null
  try {
    const xbox = await newAuth().refresh(token)
    const mc = await xbox.getMinecraft()
    await saveRefresh(xbox.save())
    current = mc
    return toAccount(mc)
  } catch {
    return null
  }
}

export async function logout(): Promise<void> {
  current = null
  await rm(tokenFile(), { force: true })
}

/** Fresh Minecraft session for launching. */
export async function session(): Promise<Minecraft> {
  if (!current) throw new Error('Not signed in.')
  if (!current.validate()) current = await current.refresh(true)
  return current
}
