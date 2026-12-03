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

const manifest = {
  version,
  minecraft: '26.3',
  fabricLoader: '0.20.1',
  managedFolders: ['mods', 'resourcepacks', 'shaderpacks'],
  files: [...files, ...external]
}
writeFileSync(join(here, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`manifest.json: ${files.length} files + ${external.length} external, version ${version}`)
console.log('Allowed mod ids for the plugin config: open each jar\'s fabric.mod.json, or check the kick log.')
