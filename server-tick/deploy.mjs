// Puts the newest McLauncherGuard on the TickHosting server and restarts it.
//
//   node server-tick/deploy.mjs              upload server-plugin/build/libs/mclauncher-guard-<newest>.jar
//   node server-tick/deploy.mjs --no-restart upload only
//
// Uses the panel's API (Pterodactyl). It needs an API key from tickhosting.com (Account → API Credentials),
// saved in server-tick/.tick-api-key (git ignores it) or in the TICK_API_KEY environment variable.
import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PANEL = 'https://tickhosting.com'
const SERVER = '447c6f2a'
const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const restart = !process.argv.includes('--no-restart')

async function apiKey() {
  if (process.env.TICK_API_KEY) return process.env.TICK_API_KEY.trim()
  // Windows often saves it as .tick-api-key.txt: both work.
  for (const name of ['.tick-api-key', '.tick-api-key.txt']) {
    try {
      const key = (await readFile(join(here, name), 'utf8')).trim()
      if (key) return key
    } catch { /* try the next name */ }
  }
  {
    console.error('No API key. Make one on tickhosting.com (Account → API Credentials) and save it in server-tick/.tick-api-key')
    process.exit(1)
  }
}
const KEY = await apiKey()

async function api(method, path, body) {
  const res = await fetch(`${PANEL}/api/client/servers/${SERVER}${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

// The newest built jar.
const libs = join(root, 'server-plugin', 'build', 'libs')
const jars = (await readdir(libs)).filter((f) => /^mclauncher-guard-[\d.]+\.jar$/.test(f))
if (!jars.length) throw new Error('No jar in server-plugin/build/libs. Build the plugin first.')
const version = (f) => f.match(/-([\d.]+)\.jar$/)[1]
const jar = jars.reduce((best, f) => (newer(version(f), version(best)) ? f : best))
console.log(`Uploading ${jar}`)

// Upload it to /plugins.
const { attributes: { url } } = await api('GET', '/files/upload')
const form = new FormData()
form.append('files', new Blob([await readFile(join(libs, jar))]), basename(jar))
const up = await fetch(`${url}&directory=${encodeURIComponent('/plugins')}`, { method: 'POST', body: form })
if (!up.ok) throw new Error(`Upload failed: ${up.status} ${(await up.text()).slice(0, 300)}`)

// Remove the older guard jars (two copies of the plugin would clash).
const list = await api('GET', `/files/list?directory=${encodeURIComponent('/plugins')}`)
const old = list.data.map((f) => f.attributes.name).filter((n) => /^mclauncher-guard-.*\.jar$/i.test(n) && n !== jar)
if (old.length) {
  await api('POST', '/files/delete', { root: '/plugins', files: old })
  console.log(`Removed ${old.join(', ')}`)
}

// Restart if it's running. A sleeping server picks the new jar up when it wakes.
const state = (await api('GET', '/resources')).attributes.current_state
if (!restart) console.log(`Not restarting (server is ${state}).`)
else if (state === 'running' || state === 'starting') {
  await api('POST', '/power', { signal: 'restart' })
  // On TickHosting's free plan the server then hibernates; the first player who joins wakes it with the new jar.
  console.log('Restarting the server. If it hibernates, joining wakes it with the new plugin.')
} else console.log(`Server is ${state}: the new plugin loads next time it starts.`)
console.log('Done.')
