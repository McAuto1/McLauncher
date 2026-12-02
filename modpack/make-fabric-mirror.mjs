// Copies Fabric Loader and its libraries into modpack/fabric/, so McLauncher can still start the game when
// Fabric's own servers can't be reached (for example during Spain's LaLiga Cloudflare blocks).
//   node modpack/make-fabric-mirror.mjs [path/to/fabric-loader-X.jar]
// Without a path it looks in the Gradle cache (the companion mod build downloads the loader there).
// Licenses: Fabric Loader (Apache-2.0), Sponge Mixin (MIT), ASM (BSD-3-Clause). All allow redistribution.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const MC = '26.3'
const LOADER = '0.20.1'
const cache = join(homedir(), '.gradle', 'caches', 'modules-2', 'files-2.1')

/** Finds group:artifact:version in the Gradle cache. */
function fromCache(coord) {
  const [group, artifact, version] = coord.split(':')
  const dir = join(cache, group, artifact, version)
  if (!existsSync(dir)) return null
  for (const hash of readdirSync(dir)) {
    const f = join(dir, hash, `${artifact}-${version}.jar`)
    if (existsSync(f)) return f
  }
  return null
}

const sha1 = (f) => createHash('sha1').update(readFileSync(f)).digest('hex')
const mavenPath = (coord) => {
  const [group, artifact, version] = coord.split(':')
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}.jar`
}

const loaderJar = process.argv[2] ?? fromCache(`net.fabricmc:fabric-loader:${LOADER}`)
if (!loaderJar) throw new Error('fabric-loader jar not found. Build the companion mod first, or pass its path.')
const installer = JSON.parse(execFileSync('unzip', ['-p', loaderJar, 'fabric-installer.json'], { encoding: 'utf8' }))

const out = join(here, 'fabric')
rmSync(join(out, 'libraries'), { recursive: true, force: true })
const libs = []
for (const lib of [...installer.libraries.common, ...installer.libraries.client]) {
  const file = fromCache(lib.name)
  if (!file) throw new Error(`${lib.name} not in the Gradle cache`)
  if (sha1(file) !== lib.sha1) throw new Error(`${lib.name}: checksum mismatch`)
  const target = join(out, 'libraries', mavenPath(lib.name))
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(file, target)
  libs.push({ name: lib.name, url: 'https://maven.fabricmc.net/', sha1: lib.sha1, size: lib.size })
}
const loaderCoord = `net.fabricmc:fabric-loader:${LOADER}`
const loaderTarget = join(out, 'libraries', mavenPath(loaderCoord))
mkdirSync(dirname(loaderTarget), { recursive: true })
copyFileSync(loaderJar, loaderTarget)
libs.push({ name: loaderCoord, url: 'https://maven.fabricmc.net/', sha1: sha1(loaderJar) })

// Same shape as https://meta.fabricmc.net/v2/versions/loader/<mc>/<loader>/profile/json.
// McLauncher points the library urls at this folder when it has to use the copy.
const now = new Date().toISOString()
const profile = {
  id: `fabric-loader-${LOADER}-${MC}`,
  inheritsFrom: MC,
  releaseTime: now,
  time: now,
  type: 'release',
  mainClass: installer.mainClass.client,
  arguments: { game: [], jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '] },
  libraries: libs
}
writeFileSync(join(out, 'profile.json'), JSON.stringify(profile, null, 2) + '\n')
console.log(`modpack/fabric: ${libs.length} libraries, profile ${profile.id}`)
