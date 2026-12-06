// Puts every data pack in server-datapack/ into the TickHosting server's world, then restarts it
// (paintings are a registry: the server only reads them when it starts).
//
//   node server-tick/datapacks.mjs              upload + restart
//   node server-tick/datapacks.mjs --no-restart upload only
//
// Same API key as deploy.mjs (server-tick/.tick-api-key or TICK_API_KEY).
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PANEL = 'https://tickhosting.com'
const SERVER = '447c6f2a'
const here = dirname(fileURLToPath(import.meta.url))
const packsDir = join(here, '..', 'server-datapack')
const restart = !process.argv.includes('--no-restart')

async function apiKey() {
  if (process.env.TICK_API_KEY) return process.env.TICK_API_KEY.trim()
  for (const name of ['.tick-api-key', '.tick-api-key.txt']) {
    try {
      const key = (await readFile(join(here, name), 'utf8')).trim()
      if (key) return key
    } catch { /* try the next name */ }
  }
  console.error('No API key. Save it in server-tick/.tick-api-key')
  process.exit(1)
}
const KEY = await apiKey()

async function api(method, path, body, raw) {
  const res = await fetch(`${PANEL}/api/client/servers/${SERVER}${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) },
    body: raw ? body : body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`)
  return text
}

const walk = async (dir) => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) =>
  e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))).flat()

// The world folder (level-name in server.properties).
const props = await api('GET', `/files/contents?file=${encodeURIComponent('/server.properties')}`)
const world = props.match(/^level-name=(.*)$/m)?.[1]?.trim() || 'world'

for (const pack of (await readdir(packsDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)) {
  const files = await walk(join(packsDir, pack))
  // Start clean, so files removed here don't linger on the server.
  await api('POST', '/files/delete', { root: `/${world}/datapacks`, files: [pack] }).catch(() => {})
  for (const f of files) {
    const rel = relative(packsDir, f).split(sep).join('/')
    await api('POST', `/files/write?file=${encodeURIComponent(`/${world}/datapacks/${rel}`)}`, await readFile(f), true)
  }
  console.log(`${pack}: ${files.length} files → /${world}/datapacks/${pack}`)
}

if (restart) {
  const state = JSON.parse(await api('GET', '/resources')).attributes.current_state
  if (state === 'running' || state === 'starting') {
    await api('POST', '/power', { signal: 'restart' })
    console.log('Restarting the server so it loads the packs.')
  } else console.log(`Server is ${state}: it loads the packs when it starts.`)
}
