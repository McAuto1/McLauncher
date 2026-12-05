// Anti-cheat setup for the TickHosting server. Safe to run again: it only changes what isn't set yet.
//
//   node server-tick/harden.mjs              apply everything and restart
//   node server-tick/harden.mjs --dry-run    show what would change, touch nothing
//   node server-tick/harden.mjs --no-restart apply, but don't restart
//
// What it does:
//   1. Plugins from Modrinth (checked by SHA-512): Grim (anticheat: fly, speed, reach, killaura, auto-clickers...),
//      PvPManager (combat tag: logging out mid-fight kills you), CoreProtect (block/chest log to prove raids & griefing).
//   2. Paper anti-xray, engine mode 2 (fake ores and air pockets everywhere a player can't see), overworld and nether.
//      Whole world height (hidden bases in mountains too). Chests, barrels and ender chests buried in stone
//      (not touching air) are hidden the same way, so stash finders see nothing real.
//   3. Random structure seeds, so cracking the world seed doesn't reveal structures.
//   4. online-mode=true in server.properties (cracked accounts can't join; McLauncher's ticket relies on it).
//   5. McLauncherGuard's old web API off (McLauncher uses Supabase; the old one is a second place that signs tickets).
//
// Same API key as deploy.mjs: server-tick/.tick-api-key(.txt) or the TICK_API_KEY environment variable.
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PANEL = 'https://tickhosting.com'
const SERVER = '447c6f2a'
const MC = '26.3'
const here = dirname(fileURLToPath(import.meta.url))
const dry = process.argv.includes('--dry-run')
const restart = !process.argv.includes('--no-restart') && !dry

// Modrinth project -> how its jar names start (to remove old copies).
const PLUGINS = [
  { project: 'grimac', prefix: /^grimac-/i },
  { project: 'pvpmanager', prefix: /^pvpmanager/i },
  { project: 'coreprotect', prefix: /^coreprotect/i }
]

async function apiKey() {
  if (process.env.TICK_API_KEY) return process.env.TICK_API_KEY.trim()
  for (const name of ['.tick-api-key', '.tick-api-key.txt']) {
    try {
      const key = (await readFile(join(here, name), 'utf8')).trim()
      if (key) return key
    } catch { /* next */ }
  }
  console.error('No API key. Save it in server-tick/.tick-api-key (see deploy.mjs).')
  process.exit(1)
}
const KEY = await apiKey()

async function api(method, path, body, raw = false) {
  const res = await fetch(`${PANEL}/api/client/servers/${SERVER}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${KEY}`, Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': raw ? 'text/plain' : 'application/json' } : {})
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
  })
  const text = await res.text()
  if (res.status === 409 && /suspended/i.test(text)) {
    console.error('The server is suspended on TickHosting. Renew it on tickhosting.com, then run this again.')
    process.exit(1)
  }
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`)
  return text
}
const json = async (method, path, body) => { const t = await api(method, path, body); return t ? JSON.parse(t) : null }
const readText = async (file) => {
  try { return await api('GET', `/files/contents?file=${encodeURIComponent(file)}`) } catch (e) {
    if (/: 404 /.test(String(e))) return null
    throw e
  }
}
async function writeText(file, text, why) {
  console.log(`${dry ? '[dry run] would write' : 'Writing'} ${file}: ${why}`)
  if (!dry) await api('POST', `/files/write?file=${encodeURIComponent(file)}`, text, true)
}
const list = async (dir) => (await json('GET', `/files/list?directory=${encodeURIComponent(dir)}`)).data.map((f) => f.attributes)

// ---------------------------------------------------------------- 1. plugins

async function newestFor(project) {
  const res = await fetch(`https://api.modrinth.com/v2/project/${project}/version?loaders=${encodeURIComponent('["paper"]')}`, {
    headers: { 'User-Agent': 'McLauncher-server-setup' }
  })
  if (!res.ok) throw new Error(`Modrinth ${project}: ${res.status}`)
  const versions = await res.json()
  // Prefer a build made for this Minecraft version; else the newest (CoreProtect often lags a version behind).
  const v = versions.find((x) => x.game_versions.includes(MC)) || versions[0]
  const file = v.files.find((f) => f.primary) || v.files[0]
  return { version: v.version_number, exact: v.game_versions.includes(MC), file }
}

const plugins = await list('/plugins')
for (const p of PLUGINS) {
  const { version, exact, file } = await newestFor(p.project)
  const have = plugins.filter((f) => f.is_file && p.prefix.test(f.name))
  if (have.some((f) => f.name === file.filename && f.size === file.size)) {
    console.log(`${p.project} ${version}: already installed.`)
    continue
  }
  if (!exact) console.log(`Note: ${p.project} ${version} doesn't list Minecraft ${MC}. Check the log that it loads.`)
  const buf = Buffer.from(await (await fetch(file.url)).arrayBuffer())
  if (createHash('sha512').update(buf).digest('hex') !== file.hashes.sha512) throw new Error(`${file.filename}: download doesn't match Modrinth's checksum`)
  console.log(`${dry ? '[dry run] would upload' : 'Uploading'} ${file.filename} (${p.project} ${version})`)
  if (dry) continue
  const { attributes: { url } } = await json('GET', '/files/upload')
  const form = new FormData()
  form.append('files', new Blob([buf]), file.filename)
  const up = await fetch(`${url}&directory=${encodeURIComponent('/plugins')}`, { method: 'POST', body: form })
  if (!up.ok) throw new Error(`Upload failed: ${up.status}`)
  const old = have.map((f) => f.name).filter((n) => n !== file.filename)
  if (old.length) {
    await api('POST', '/files/delete', { root: '/plugins', files: old })
    console.log(`Removed ${old.join(', ')}`)
  }
}

// ---------------------------------------------------------------- 2-3. Paper world config

const OVERWORLD_XRAY = `  anti-xray:
    enabled: true
    engine-mode: 2
    hidden-blocks:
    - air
    - copper_ore
    - deepslate_copper_ore
    - raw_copper_block
    - diamond_ore
    - deepslate_diamond_ore
    - emerald_ore
    - deepslate_emerald_ore
    - gold_ore
    - deepslate_gold_ore
    - iron_ore
    - deepslate_iron_ore
    - raw_iron_block
    - lapis_ore
    - deepslate_lapis_ore
    - redstone_ore
    - deepslate_redstone_ore
    lava-obscures: false
    max-block-height: 320
    replacement-blocks:
    - chest
    - trapped_chest
    - barrel
    - ender_chest
    - amethyst_block
    - andesite
    - budding_amethyst
    - calcite
    - coal_ore
    - deepslate_coal_ore
    - deepslate
    - diorite
    - dirt
    - emerald_ore
    - granite
    - gravel
    - oak_planks
    - smooth_basalt
    - stone
    - tuff
    update-radius: 2
    use-permission: false
`
const NETHER_XRAY = `  anti-xray:
    enabled: true
    engine-mode: 2
    hidden-blocks:
    - air
    - ancient_debris
    - bone_block
    - glowstone
    - magma_block
    - nether_bricks
    - nether_gold_ore
    - nether_quartz_ore
    - polished_blackstone_bricks
    lava-obscures: false
    max-block-height: 128
    replacement-blocks:
    - basalt
    - blackstone
    - gravel
    - netherrack
    - soul_sand
    - soul_soil
    update-radius: 2
    use-permission: false
`

/** Put `block` (an indented "  anti-xray:" section) under the top-level "anticheat:" key, replacing what's there. */
function withAntiXray(yaml, block) {
  const lines = (yaml ?? '').replace(/\r\n/g, '\n').split('\n')
  const top = lines.findIndex((l) => /^anticheat:\s*$/.test(l))
  if (top < 0) return `${(yaml ?? '').replace(/\s*$/, '\n')}anticheat:\n${block}`
  let end = top + 1
  while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++
  const start = lines.findIndex((l, i) => i > top && i < end && /^ {2}anti-xray:\s*$/.test(l))
  const blockLines = block.replace(/\n$/, '').split('\n')
  if (start < 0) lines.splice(top + 1, 0, ...blockLines)
  else {
    let stop = start + 1
    while (stop < end && (lines[stop].trim() === '' || /^ {3,}/.test(lines[stop]))) stop++
    lines.splice(start, stop - start, ...blockLines)
  }
  return lines.join('\n')
}

const defaultsFile = '/config/paper-world-defaults.yml'
const defaults = await readText(defaultsFile)
if (defaults === null) console.log(`${defaultsFile} not found: start the server once so Paper makes it, then run this again.`)
else {
  let next = withAntiXray(defaults, OVERWORLD_XRAY)
  next = next.replace(/(generate-random-seeds-for-all:\s*)false/, '$1true')
  if (next.replace(/\s+$/, '') !== defaults.replace(/\r\n/g, '\n').replace(/\s+$/, '')) {
    await writeText(defaultsFile, next, 'anti-xray (engine mode 2) and random structure seeds')
  } else console.log('Anti-xray and structure seeds: already set.')
}

// The nether gets its own ore list (in its world folder's paper-world.yml).
const props = (await readText('/server.properties')) ?? ''
const level = (props.match(/^level-name=(.*)$/m)?.[1] || 'world').trim()
const root = await list('/')
const netherDir = [`${level}_nether`, `${level}/DIM-1`].find((d) => root.some((f) => !f.is_file && f.name === d.split('/')[0]))
if (!netherDir) console.log(`Nether folder not found (${level}_nether): it isn't made yet. Run this again after the nether exists.`)
else {
  const file = `/${netherDir}/paper-world.yml`
  const cur = await readText(file)
  const next = withAntiXray(cur, NETHER_XRAY)
  if ((cur ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '') !== next.replace(/\s+$/, '')) await writeText(file, next, 'nether anti-xray')
  else console.log('Nether anti-xray: already set.')
}

// ---------------------------------------------------------------- 4. server.properties

if (/^online-mode=false/m.test(props)) {
  await writeText('/server.properties', props.replace(/^online-mode=false/m, 'online-mode=true'), 'online-mode=true')
} else console.log(`online-mode: ${props.match(/^online-mode=(.*)$/m)?.[1] ?? '(not found)'}`)

// ---------------------------------------------------------------- 5. McLauncherGuard's old web API

const guardFile = '/plugins/McLauncherGuard/config.yml'
const guard = await readText(guardFile)
if (guard === null) console.log(`${guardFile} not found: start the server once with McLauncherGuard, then run this again.`)
else if (/^api:\s*\n\s+enabled:\s*true/m.test(guard.replace(/\r\n/g, '\n'))) {
  await writeText(guardFile, guard.replace(/\r\n/g, '\n').replace(/^(api:\s*\n\s+enabled:\s*)true/m, '$1false'), 'old web API off')
} else console.log('McLauncherGuard old web API: already off.')

// ---------------------------------------------------------------- restart

const state = JSON.parse(await api('GET', '/resources')).attributes.current_state
if (!restart) console.log(`Not restarting (server is ${state}). Changes load at the next start.`)
else if (state === 'running' || state === 'starting') {
  await api('POST', '/power', { signal: 'restart' })
  console.log('Restarting. If it hibernates, the first player to join wakes it with everything loaded.')
} else console.log(`Server is ${state}: everything loads next time it starts.`)
console.log('Done.')
