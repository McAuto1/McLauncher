// Draws the starter cosmetics (capes, hat models, hat icons) into modpack/cosmetics/.
// Run from launcher/:  npx electron scripts/cosmetics/make.cjs
// Existing files are kept unless you pass --force. --only=lumen,moon draws just those capes (and overwrites them).
// The Minecraft-themed capes use the game's own textures, read from a Minecraft client jar: --mc=<path to the jar>
// (by default the newest one Fabric Loom downloaded into ~/.gradle/caches/fabric-loom). Nothing from it is copied
// into the repo except the finished cape art.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const repo = path.resolve(__dirname, '../../..')
const outArg = process.argv.find((a) => a.startsWith('--out='))
const out = outArg ? path.resolve(outArg.slice(6)) : path.join(repo, 'modpack', 'cosmetics')
const force = process.argv.includes('--force')
const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean)
const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`

// Game textures the capes use (paths under assets/minecraft/textures/, without .png).
const MC_TEXTURES = [
  'block/grass_block_side', 'block/grass_block_top', 'block/dirt', 'block/stone', 'block/coal_ore', 'block/iron_ore', 'block/diamond_ore',
  'block/lapis_ore', 'block/redstone_ore', 'block/copper_ore', 'block/deepslate', 'block/deepslate_diamond_ore', 'block/deepslate_redstone_ore',
  'block/deepslate_lapis_ore', 'block/deepslate_gold_ore', 'block/bedrock', 'block/oak_log', 'block/oak_leaves', 'block/short_grass', 'block/poppy',
  'block/dandelion', 'block/torch', 'block/cut_copper', 'block/exposed_cut_copper', 'block/weathered_cut_copper', 'block/oxidized_cut_copper',
  'block/copper_bulb_lit', 'block/smooth_stone', 'block/redstone_dust_dot', 'block/redstone_dust_line0', 'block/redstone_dust_overlay',
  'block/redstone_torch', 'block/redstone_lamp_on', 'block/repeater_on', 'block/prismarine', 'block/prismarine_bricks', 'block/dark_prismarine',
  'block/sea_lantern', 'block/obsidian', 'block/nether_portal', 'block/end_portal_frame_side', 'block/sculk', 
  'block/sculk_shrieker_side', 'block/sculk_catalyst_side_bloom', 'block/carved_pumpkin', 'block/snow', 'block/honeycomb_block',
  'block/beehive_front_honey', 'block/beehive_side', 'block/cherry_leaves', 'block/cherry_log', 'block/pink_petals',
  'item/diamond', 'item/ender_eye', 'entity/bee/bee', 'entity/snow_golem/snow_golem', 'entity/end_portal/end_portal', 'environment/end_sky',
  'particle/bubble', 'particle/cherry_0', 'particle/cherry_4', 'particle/cherry_8'
]

function findJar() {
  const arg = process.argv.find((a) => a.startsWith('--mc='))
  if (arg) return path.resolve(arg.slice(5))
  const loom = path.join(os.homedir(), '.gradle', 'caches', 'fabric-loom')
  const jars = fs.existsSync(loom)
    ? fs.readdirSync(loom).map((v) => path.join(loom, v, 'minecraft-client.jar')).filter((f) => fs.existsSync(f))
    : []
  return jars.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
}

/** Unzips the textures from the client jar into a temp folder and returns them as data URLs keyed "mc:block/stone". */
function gameTextures() {
  const jar = findJar()
  if (!jar || !fs.existsSync(jar)) {
    console.warn('cosmetics: no Minecraft client jar found (pass --mc=<jar>). Minecraft-themed capes are skipped.')
    return {}
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-tex-'))
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'unzip'
  const names = MC_TEXTURES.map((t) => `assets/minecraft/textures/${t}.png`)
  if (process.platform === 'win32') execFileSync(tar, ['-xf', jar, '-C', tmp, ...names])
  else execFileSync(tar, ['-q', '-o', jar, ...names, '-d', tmp])
  const out = {}
  for (const t of MC_TEXTURES) out[`mc:${t}`] = dataUrl(path.join(tmp, 'assets', 'minecraft', 'textures', `${t}.png`))
  fs.rmSync(tmp, { recursive: true, force: true })
  return out
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600 })
  await win.loadFile(path.join(__dirname, 'art.html'))
  const inputs = {
    lumen: dataUrl(path.join(repo, 'modpack', 'cosmetics-src', 'lumen-math.png')),
    arech: dataUrl(path.join(repo, 'launcher', 'src', 'renderer', 'assets', 'eggs', 'arech-shoe.png')),
    face: dataUrl(path.join(repo, 'launcher', 'src', 'renderer', 'assets', 'eggs', 'arech-face.png')),
    ...gameTextures()
  }
  const files = await win.webContents.executeJavaScript(`makeAll(${JSON.stringify(inputs)})`).catch((e) => {
    console.error('cosmetics: drawing failed:', e)
    app.exit(1)
    throw e
  })
  let written = 0
  for (const [rel, data] of Object.entries(files)) {
    const target = path.join(out, rel)
    if (only.length ? !only.some((n) => rel === `capes/${n}.png`) : !force && fs.existsSync(target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (data.startsWith('data:')) fs.writeFileSync(target, Buffer.from(data.split(',')[1], 'base64'))
    else fs.writeFileSync(target, data)
    written++
  }
  console.log(`cosmetics: ${written} files written, ${Object.keys(files).length - written} kept`)
  app.quit()
})
