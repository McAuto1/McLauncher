// Draws the McLauncher "ML" pixel icon and writes resources/icon.png (512x512).
// Run: node scripts/make-icon.cjs
const { deflateSync } = require('node:zlib')
const { writeFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

const N = 32 // pixel grid
const SCALE = 16 // 32 * 16 = 512 px
const C = {
  ice: [143, 216, 255, 255],
  ink: [6, 38, 58, 255],
  red: [226, 72, 74, 255],
  snow: [244, 251, 255, 255],
  leaf: [63, 174, 106, 255],
  berry: [226, 72, 74, 255],
  clear: [0, 0, 0, 0]
}
const grid = Array.from({ length: N }, () => Array(N).fill(C.clear))
const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) grid[y][x] = c }
const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c) }

// Tile: red frame with ice-blue inside, corners cut for a rounded look.
rect(1, 2, 30, 30, C.red)
rect(3, 4, 28, 28, C.ice)
for (const [x, y] of [[1, 2], [30, 2], [1, 30], [30, 30]]) set(x, y, C.clear)

// Snow cap on top with drips.
rect(2, 1, 29, 4, C.snow)
for (const [x, y] of [[1, 2], [30, 2]]) set(x, y, C.clear)
set(2, 1, C.clear); set(29, 1, C.clear)
rect(6, 5, 7, 6, C.snow)
rect(15, 5, 16, 5, C.snow)
rect(21, 5, 22, 7, C.snow)

// Holly on the snow, top right.
for (const [x, y] of [[23, 2], [24, 1], [24, 2], [25, 2], [28, 2], [29, 1], [29, 2], [27, 2]]) set(x, y, C.leaf)
rect(25, 3, 26, 4, C.berry)

// "ML" in a 5x7 pixel font, each font pixel = 2x2 grid cells.
const glyphs = {
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111']
}
const drawGlyph = (g, ox, oy) =>
  g.forEach((row, y) => [...row].forEach((bit, x) => bit === '1' && rect(ox + x * 2, oy + y * 2, ox + x * 2 + 1, oy + y * 2 + 1, C.ink)))
drawGlyph(glyphs.M, 5, 11)
drawGlyph(glyphs.L, 17, 11)
// Small shine under the letters.
rect(5, 26, 26, 26, [181, 230, 255, 255])

// Encode PNG.
const size = N * SCALE
const raw = Buffer.alloc((size * 4 + 1) * size)
for (let y = 0; y < size; y++) {
  raw[y * (size * 4 + 1)] = 0
  for (let x = 0; x < size; x++) {
    const c = grid[Math.floor(y / SCALE)][Math.floor(x / SCALE)]
    raw.set(c, y * (size * 4 + 1) + 1 + x * 4)
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
ihdr[8] = 8; ihdr[9] = 6 // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])
const out = join(__dirname, '..', 'resources')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'icon.png'), png)
console.log(`resources/icon.png ${size}x${size}`)
