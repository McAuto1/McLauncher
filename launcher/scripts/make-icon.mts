// Renders the Santa-hat creeper logo to resources/icon.png (512 x 512).
// Run: npm run icon   (Node 24 runs TypeScript directly)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOGO_SIZE, logoPixels } from '../src/shared/logoPixels.ts'

const SCALE = 16
const size = LOGO_SIZE * SCALE
const rgba = new Uint8Array(size * size * 4)

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

// Soft dark rounded backing so the green face reads on any desktop wallpaper.
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const cx = Math.max(0, Math.abs(x - size / 2 + 0.5) - size * 0.36)
    const cy = Math.max(0, Math.abs(y - size / 2 + 0.5) - size * 0.36)
    const inside = Math.hypot(cx, cy) <= size * 0.12
    if (inside) rgba.set([11, 22, 48, 255], (y * size + x) * 4)
  }
}

for (const p of logoPixels()) {
  const [r, g, b] = hex(p.c)
  for (let y = p.y * SCALE; y < (p.y + p.h) * SCALE; y++)
    for (let x = p.x * SCALE; x < (p.x + p.w) * SCALE; x++) rgba.set([r, g, b, 255], (y * size + x) * 4)
}

const raw = Buffer.alloc((size * 4 + 1) * size)
for (let y = 0; y < size; y++) {
  raw[y * (size * 4 + 1)] = 0
  raw.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1)
}
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf: Buffer) => {
  let c = 0xffffffff
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(size, 0)
ihdr.writeUInt32BE(size, 4)
ihdr[8] = 8
ihdr[9] = 6
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])
const out = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'resources')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'icon.png'), png)
console.log(`resources/icon.png ${size}x${size}`)
