// Builds modpack/manifest.json from everything in modpack/files/.
// Usage: node modpack/make-manifest.mjs 2026.12.1
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const filesDir = join(here, 'files')
const version = process.argv[2]
if (!version) {
  console.error('Give a modpack version, e.g. node modpack/make-manifest.mjs 2026.12.1')
  process.exit(1)
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })

const files = walk(filesDir)
  .filter((p) => !p.endsWith('.gitkeep'))
  .map((p) => {
    const path = relative(filesDir, p).split(sep).join('/')
    return { path, url: `files/${path}`, sha1: createHash('sha1').update(readFileSync(p)).digest('hex') }
  })

// Files from their creator's official page (e.g. resource packs whose licence forbids re-uploading them).
const external = JSON.parse(readFileSync(join(here, 'external.json'), 'utf8')).files

// Mod ids (fabric.mod.json "id") of every mod jar. McLauncherGuard allows exactly these, so adding a mod here
// doesn't need a server config change. modpack/files/ jars: by file name. external.json: its "modId".
const LOCAL_IDS = { 'fabric-api-': 'fabric-api', 'mclauncher-companion-': 'mclauncher-companion' }
const modIds = new Set()
for (const f of files.filter((x) => x.path.startsWith('mods/'))) {
  const name = f.path.slice(5)
  const hit = Object.keys(LOCAL_IDS).find((p) => name.startsWith(p))
  if (hit) modIds.add(LOCAL_IDS[hit])
  else console.warn(`No mod id known for ${f.path}: add it to LOCAL_IDS in make-manifest.mjs`)
}
for (const f of external.filter((x) => x.path.startsWith('mods/'))) {
  if (f.modId) modIds.add(f.modId)
  else console.warn(`external.json: ${f.path} has no modId`)
}

const manifest = {
  version,
  minecraft: '26.3',
  fabricLoader: '0.20.1',
  managedFolders: ['mods', 'resourcepacks', 'shaderpacks'],
  modIds: [...modIds].sort(),
  files: [...files, ...external]
}
writeFileSync(join(here, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`manifest.json: ${files.length} files + ${external.length} external, version ${version}`)
console.log(`Mod ids the server will allow: ${[...modIds].sort().join(', ')}`)
