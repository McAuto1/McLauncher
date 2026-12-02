// Draws the starter cosmetics (capes, hat models, hat icons) into modpack/cosmetics/.
// Run from launcher/:  npx electron scripts/cosmetics/make.cjs
// Existing files are kept unless you pass --force. Your own capes (custom-*.png) are never touched.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const repo = path.resolve(__dirname, '../../..')
const out = path.join(repo, 'modpack', 'cosmetics')
const force = process.argv.includes('--force')
const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600 })
  await win.loadFile(path.join(__dirname, 'art.html'))
  const inputs = {
    lumen: dataUrl(path.join(repo, 'modpack', 'cosmetics-src', 'lumen-math.png')),
    arech: dataUrl(path.join(repo, 'launcher', 'src', 'renderer', 'assets', 'eggs', 'arech-shoe.png'))
  }
  const files = await win.webContents.executeJavaScript(`makeAll(${JSON.stringify(inputs)})`)
  let written = 0
  for (const [rel, data] of Object.entries(files)) {
    const target = path.join(out, rel)
    if (!force && fs.existsSync(target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (data.startsWith('data:')) fs.writeFileSync(target, Buffer.from(data.split(',')[1], 'base64'))
    else fs.writeFileSync(target, data)
    written++
  }
  console.log(`cosmetics: ${written} files written, ${Object.keys(files).length - written} kept`)
  app.quit()
})
