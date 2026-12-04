/* eslint-disable */
// Procedural art for the starter cosmetics. Runs in a hidden Electron window (see make.cjs).
// Capes are HD: 512x256, the standard 64x32 cape layout at 8x. The art goes on the outer face
// (texture area x 1..11, y 1..17 in 64x32 units).

const S = 8
const FW = 10 * S // 80
const FH = 16 * S // 128

function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
}
function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src })

/** Builds a cape: `edge` paints the thin sides, `art` draws the outer face (80x128 px), `inner` the side touching the back. */
function cape({ edge, inner, art }) {
  const c = canvas(512, 256)
  const g = c.getContext('2d')
  g.imageSmoothingEnabled = true
  g.fillStyle = edge
  g.fillRect(0, 0, 22 * S, 17 * S)
  g.fillStyle = inner
  g.fillRect(12 * S, 1 * S, FW, FH)
  g.save()
  g.translate(S, S)
  g.beginPath()
  g.rect(0, 0, FW, FH)
  g.clip()
  art(g)
  g.restore()
  // Thin dark rim so the outer face reads as cloth with a hem.
  g.strokeStyle = 'rgba(0,0,0,0.25)'
  g.lineWidth = 2
  g.strokeRect(S + 1, S + 1, FW - 2, FH - 2)
  return c.toDataURL('image/png')
}

function vgrad(g, stops, y0 = 0, y1 = FH) {
  const gr = g.createLinearGradient(0, y0, 0, y1)
  stops.forEach(([o, col]) => gr.addColorStop(o, col))
  return gr
}
function noise(g, seed, alpha = 0.06, size = 2) {
  const r = rng(seed)
  for (let y = 0; y < FH; y += size)
    for (let x = 0; x < FW; x += size) {
      const v = r()
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * alpha})` : `rgba(0,0,0,${(0.5 - v) * alpha})`
      g.fillRect(x, y, size, size)
    }
}
function snowDots(g, seed, n, color = '#fff', maxR = 2.2) {
  const r = rng(seed)
  g.fillStyle = color
  for (let i = 0; i < n; i++) {
    g.globalAlpha = 0.4 + r() * 0.6
    g.beginPath()
    g.arc(r() * FW, r() * FH, 0.6 + r() * maxR, 0, Math.PI * 2)
    g.fill()
  }
  g.globalAlpha = 1
}
function pineTree(g, x, y, h, body, snow) {
  const w = h * 0.62
  g.fillStyle = '#4a2f1a'
  g.fillRect(x - h * 0.05, y - h * 0.12, h * 0.1, h * 0.12)
  for (let i = 0; i < 3; i++) {
    const ty = y - h * 0.1 - i * h * 0.26
    const tw = w * (1 - i * 0.24)
    g.fillStyle = body
    g.beginPath()
    g.moveTo(x, ty - h * 0.42)
    g.lineTo(x + tw / 2, ty)
    g.lineTo(x - tw / 2, ty)
    g.closePath()
    g.fill()
    if (snow) {
      g.fillStyle = snow
      g.beginPath()
      g.moveTo(x, ty - h * 0.42)
      g.lineTo(x + tw * 0.16, ty - h * 0.3)
      g.lineTo(x - tw * 0.2, ty - h * 0.27)
      g.closePath()
      g.fill()
    }
  }
}
function snowflake(g, x, y, r, color, width = 2) {
  g.save()
  g.translate(x, y)
  g.strokeStyle = color
  g.lineWidth = width
  g.lineCap = 'round'
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3)
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(0, -r)
    g.moveTo(0, -r * 0.55)
    g.lineTo(r * 0.22, -r * 0.75)
    g.moveTo(0, -r * 0.55)
    g.lineTo(-r * 0.22, -r * 0.75)
    g.moveTo(0, -r * 0.3)
    g.lineTo(r * 0.16, -r * 0.42)
    g.moveTo(0, -r * 0.3)
    g.lineTo(-r * 0.16, -r * 0.42)
    g.stroke()
  }
  g.restore()
}
function star(g, x, y, r, inner, fill) {
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2
    const rr = i % 2 ? inner : r
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  g.closePath()
  g.fillStyle = fill
  g.fill()
}
function glow(g, x, y, r, color) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r)
  gr.addColorStop(0, color)
  gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr
  g.fillRect(x - r, y - r, r * 2, r * 2)
}
function hollyLeaf(g, x, y, s, angle) {
  g.save()
  g.translate(x, y)
  g.rotate(angle)
  g.fillStyle = '#1f6b34'
  g.beginPath()
  g.moveTo(0, 0)
  for (let i = 0; i <= 4; i++) g.quadraticCurveTo(s * (0.25 + i * 0.25) - s * 0.12, -s * 0.38 + (i % 2) * s * 0.1, s * (i * 0.25), -s * 0.18)
  g.lineTo(s, 0)
  for (let i = 4; i >= 0; i--) g.quadraticCurveTo(s * (i * 0.25) + s * 0.12, s * 0.38 - (i % 2) * s * 0.1, s * (i * 0.25 - 0.25), s * 0.18)
  g.closePath()
  g.fill()
  g.strokeStyle = '#3f9b55'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(2, 0)
  g.lineTo(s - 4, 0)
  g.stroke()
  g.restore()
}
function berries(g, x, y, s) {
  for (const [dx, dy] of [[0, 0], [s * 0.9, s * 0.2], [s * 0.35, s * 0.85]]) {
    g.fillStyle = '#c8323c'
    g.beginPath()
    g.arc(x + dx, y + dy, s * 0.55, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = 'rgba(255,255,255,0.6)'
    g.beginPath()
    g.arc(x + dx - s * 0.18, y + dy - s * 0.18, s * 0.16, 0, Math.PI * 2)
    g.fill()
  }
}
function house(g, x, y, w, h, wall, roof) {
  g.fillStyle = wall
  g.fillRect(x, y - h, w, h)
  g.fillStyle = roof
  g.beginPath()
  g.moveTo(x - 3, y - h)
  g.lineTo(x + w / 2, y - h - w * 0.45)
  g.lineTo(x + w + 3, y - h)
  g.closePath()
  g.fill()
  g.fillStyle = '#f4f8ff'
  g.beginPath()
  g.moveTo(x - 3, y - h)
  g.lineTo(x + w / 2, y - h - w * 0.45)
  g.lineTo(x + w + 3, y - h)
  g.lineTo(x + w / 2, y - h - w * 0.3)
  g.closePath()
  g.fill()
  glow(g, x + w / 2, y - h / 2, w * 0.7, 'rgba(255,190,90,0.35)')
  g.fillStyle = '#ffd36b'
  g.fillRect(x + w * 0.2, y - h * 0.7, w * 0.22, h * 0.3)
  g.fillRect(x + w * 0.58, y - h * 0.7, w * 0.22, h * 0.3)
}

/** Paints the face as a grid of square texels: fn(i, j) gives a color, or null to leave it. */
function grid(g, s, fn) {
  for (let j = 0; j < FH / s; j++) for (let i = 0; i < FW / s; i++) {
    const c = fn(i, j)
    if (c) { g.fillStyle = c; g.fillRect(i * s, j * s, s, s) }
  }
}
/** Pixel sprite from rows of characters; pal maps a character to a color ('.' = empty). */
function sprite(g, x, y, s, rows, pal) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { const c = pal[ch]; if (c) { g.fillStyle = c; g.fillRect(x + i * s, y + j * s, s, s) } }))
}
function px(g, x, y, w, h, c) {
  g.fillStyle = c
  g.fillRect(x, y, w, h)
}
/** Four-point twinkle. */
function sparkle(g, x, y, r, c) {
  g.fillStyle = c
  g.beginPath()
  g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r)
  g.fill()
}

// ---------------------------------------------------------------- Minecraft textures
// Filled by makeAll from the game's client jar ("block/stone" -> Image). Tints match the game's defaults.
const MC = {}
const GRASS = '#91bd59'
const FOLIAGE = '#77ab2f'
const REDSTONE = '#ff3300'
function mc(name) {
  const img = MC[name]
  if (!img) throw new Error(`Missing Minecraft texture ${name} (run make.cjs with --mc=<client jar>)`)
  return img
}
/** Draws a texture (a name, image or canvas) crisp at x, y, size px. Animated strips: pick a frame. */
function block(g, src, x, y, size = 16, frame = 0) {
  const img = typeof src === 'string' ? mc(src) : src
  const w = img.width
  const frames = Math.max(1, Math.floor(img.height / w))
  const was = g.imageSmoothingEnabled
  g.imageSmoothingEnabled = false
  g.drawImage(img, 0, (frame % frames) * w, w, w, x, y, size, size)
  g.imageSmoothingEnabled = was
}
/** A grayscale texture colored like the game does it (multiply), keeping its transparency. First frame only. */
function tintedImg(img, color) {
  const w = img.width
  const c = canvas(w, w)
  const x = c.getContext('2d')
  x.drawImage(img, 0, 0, w, w, 0, 0, w, w)
  x.globalCompositeOperation = 'multiply'
  x.fillStyle = color
  x.fillRect(0, 0, w, w)
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(img, 0, 0, w, w, 0, 0, w, w)
  return c
}
const tinted = (name, color) => tintedImg(mc(name), color)
/** Darkens the whole face a little, so the art in front stands out. */
function dim(g, a) {
  g.fillStyle = `rgba(0,0,0,${a})`
  g.fillRect(0, 0, FW, FH)
}

// ---------------------------------------------------------------- capes
const CAPES = {
  candy: () => cape({
    edge: '#e8e2da', inner: '#a8222c',
    art(g) {
      g.fillStyle = '#f6f2ec'
      g.fillRect(0, 0, FW, FH)
      g.save()
      g.rotate(-Math.PI / 5)
      for (let i = -20; i < 30; i++) {
        g.fillStyle = i % 2 ? '#d22f3a' : '#8fd8a0'
        if (i % 4 === 1) g.fillStyle = '#2f9b55'
        if (i % 2 === 0) continue
        g.fillRect(i * 14, -100, 9, 400)
      }
      g.restore()
      g.globalCompositeOperation = 'overlay'
      g.fillStyle = vgrad(g, [[0, 'rgba(255,255,255,0.4)'], [1, 'rgba(0,0,0,0.35)']])
      g.fillRect(0, 0, FW, FH)
      g.globalCompositeOperation = 'source-over'
    }
  }),
  crystal: () => cape({
    edge: '#8fc4ea', inner: '#4f86b8',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#dff4ff'], [0.5, '#9fd3ff'], [1, '#5c9ad3']])
      g.fillRect(0, 0, FW, FH)
      const r = rng(13)
      for (let i = 0; i < 18; i++) {
        g.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.2})`
        g.beginPath()
        const x = r() * FW, y = r() * FH, s = 8 + r() * 18
        g.moveTo(x, y - s); g.lineTo(x + s * 0.5, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.5, y)
        g.fill()
      }
      glow(g, 40, 62, 40, 'rgba(255,255,255,0.7)')
      snowflake(g, 40, 62, 28, '#ffffff', 3)
      snowflake(g, 40, 62, 14, '#7fbbe8', 1.6)
    }
  }),
  northern: () => cape({
    edge: '#0b1d33', inner: '#06101f',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#040b1a'], [1, '#0d2744']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 19, 60, '#ffffff', 0.9)
      g.globalCompositeOperation = 'lighter'
      const bands = [['rgba(80,255,170,0.45)', 30, 0], ['rgba(90,180,255,0.4)', 48, 1.5], ['rgba(190,110,255,0.35)', 64, 3]]
      for (const [col, y, ph] of bands) {
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = col
          g.globalAlpha = 0.18
          g.lineWidth = 10 - k * 0.5
          g.beginPath()
          for (let x = 0; x <= FW; x += 4) g.lineTo(x, y + Math.sin(x / 13 + ph) * 9 + k * 2.2)
          g.stroke()
        }
      }
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      for (let i = 0; i < 6; i++) pineTree(g, 6 + i * 14, FH, 30 + (i % 2) * 8, '#04120c', null)
    }
  }),
  creeper: () => cape({
    edge: '#2f7a26', inner: '#1d4e18',
    art(g) {
      const r = rng(29)
      const px = 10
      for (let y = 0; y < FH; y += px) for (let x = 0; x < FW; x += px) {
        g.fillStyle = ['#4caf3f', '#5cbf4a', '#3d9a33', '#6acb55', '#46a83c'][(r() * 5) | 0]
        g.fillRect(x, y, px, px)
      }
      const face = [[1, 1], [2, 1], [5, 1], [6, 1], [1, 2], [2, 2], [5, 2], [6, 2], [3, 3], [4, 3], [2, 4], [3, 4], [4, 4], [5, 4], [2, 5], [3, 5], [4, 5], [5, 5], [2, 6], [5, 6]]
      g.fillStyle = '#10200e'
      for (const [x, y] of face) g.fillRect(x * px, 40 + y * px, px, px)
      // Santa hat at the top
      g.fillStyle = '#c8323c'
      g.beginPath(); g.moveTo(0, 36); g.lineTo(FW, 36); g.lineTo(FW * 0.75, 6); g.lineTo(FW * 0.2, 14); g.fill()
      g.fillStyle = '#f6f3ec'
      g.fillRect(0, 30, FW, 12)
      g.beginPath(); g.arc(FW * 0.18, 12, 8, 0, 7); g.fill()
    }
  }),
  frozen: () => cape({
    edge: '#24407a', inner: '#142a55',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#2a4c96'], [1, '#13285a']])
      g.fillRect(0, 0, FW, FH)
      g.strokeStyle = 'rgba(200,230,255,0.25)'
      g.lineWidth = 1
      for (let i = -FH; i < FW; i += 10) {
        g.beginPath(); g.moveTo(i, 0); g.lineTo(i + FH, FH); g.moveTo(i + FH, 0); g.lineTo(i, FH); g.stroke()
      }
      // shield
      g.fillStyle = vgrad(g, [[0, '#e8eef8'], [1, '#9fb0c8']], 30, 100)
      g.beginPath()
      g.moveTo(16, 30); g.lineTo(64, 30); g.lineTo(64, 64); g.quadraticCurveTo(64, 90, 40, 102); g.quadraticCurveTo(16, 90, 16, 64); g.closePath(); g.fill()
      g.fillStyle = '#1f3a7a'
      g.beginPath()
      g.moveTo(20, 34); g.lineTo(60, 34); g.lineTo(60, 64); g.quadraticCurveTo(60, 86, 40, 97); g.quadraticCurveTo(20, 86, 20, 64); g.closePath(); g.fill()
      snowflake(g, 40, 62, 16, '#dff0ff', 2.4)
      // little crown on top of the shield
      g.fillStyle = '#d8e2f0'
      g.beginPath(); g.moveTo(28, 30); g.lineTo(28, 20); g.lineTo(34, 25); g.lineTo(40, 16); g.lineTo(46, 25); g.lineTo(52, 20); g.lineTo(52, 30); g.fill()
    }
  }),
  star: () => cape({
    edge: '#3a2405', inner: '#1f1404',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0d1230'], [1, '#1a1440']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 41, 60, '#fff3c4', 1)
      g.save()
      g.translate(40, 58)
      for (let i = 0; i < 16; i++) {
        g.rotate(Math.PI / 8)
        g.fillStyle = i % 2 ? 'rgba(255,215,106,0.25)' : 'rgba(255,240,200,0.18)'
        g.beginPath(); g.moveTo(-3, 0); g.lineTo(0, -90); g.lineTo(3, 0); g.fill()
      }
      g.restore()
      glow(g, 40, 58, 40, 'rgba(255,200,80,0.8)')
      star(g, 40, 58, 24, 10, '#ffd76a')
      star(g, 40, 58, 14, 6, '#fff3c4')
      g.strokeStyle = '#ffc23d'
      g.lineWidth = 2
      g.strokeRect(5, 5, FW - 10, FH - 10)
    }
  }),
  // Just the Lumen Math logo, glowing on black.
  lumen: ({ lumen: img }) => cape({
    edge: '#050505', inner: '#020202',
    art(g) {
      g.fillStyle = '#000'
      g.fillRect(0, 0, FW, FH)
      glow(g, 40, 64, 56, 'rgba(90,110,255,0.42)')
      glow(g, 40, 64, 30, 'rgba(190,120,255,0.28)')
      const w = 78
      const h = w * (img.height / img.width)
      g.globalCompositeOperation = 'lighter'
      g.drawImage(img, 40 - w / 2, 64 - h / 2, w, h)
      g.globalCompositeOperation = 'source-over'
    }
  }),
  // Arech's face in the full moon over the snowy hills.
  moon: ({ face }) => cape({
    edge: '#0b1430', inner: '#070d22',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#060c20'], [1, '#1b2c58']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 77, 60, '#ffffff', 0.9)
      glow(g, 40, 50, 48, 'rgba(255,240,200,0.6)')
      g.fillStyle = '#fbf4dc'
      g.beginPath(); g.arc(40, 50, 31, 0, 7); g.fill()
      g.save()
      g.beginPath(); g.arc(40, 50, 29, 0, 7); g.clip()
      g.drawImage(face, 11, 21, 58, 58)
      g.restore()
      g.strokeStyle = 'rgba(255,236,190,0.9)'
      g.lineWidth = 1.5
      g.beginPath(); g.arc(40, 50, 29.5, 0, 7); g.stroke()
      g.fillStyle = '#0d1a3a'
      g.beginPath(); g.moveTo(0, 104); g.lineTo(18, 92); g.lineTo(32, 100); g.lineTo(52, 86); g.lineTo(80, 102); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      g.fillStyle = '#e9f1fc'
      g.beginPath(); g.moveTo(0, 114); g.quadraticCurveTo(40, 106, FW, 114); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      g.fillStyle = '#fff3cf'
      g.font = '800 10px "Segoe UI", sans-serif'
      g.textAlign = 'center'
      g.fillText('ARECH MOON', 40, 96)
    }
  }),
  arech: ({ arech: img }) => cape({
    edge: '#6b4528', inner: '#3a2414',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#ffd36b'], [1, '#d6762e']])
      g.fillRect(0, 0, FW, FH)
      g.save()
      g.translate(40, 64)
      for (let i = 0; i < 12; i++) {
        g.rotate(Math.PI / 6)
        g.fillStyle = 'rgba(255,255,255,0.18)'
        g.beginPath(); g.moveTo(-6, 0); g.lineTo(0, -100); g.lineTo(6, 0); g.fill()
      }
      g.restore()
      const h = 96
      const w = h * (img.width / img.height)
      g.drawImage(img, 40 - w / 2, 16, w, h)
      g.fillStyle = '#3a1d0c'
      g.font = '900 11px "Segoe UI", sans-serif'
      g.textAlign = 'center'
      g.fillText('ARECH', 40, 122)
    }
  }),
  // The server's own cape: a swallowtail banner with a laurel crest.
  lgs: () => cape({
    edge: '#8e1f29', inner: '#4a1018',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0e1a3a'], [1, '#060d22']])
      g.fillRect(0, 0, FW, FH)
      g.strokeStyle = 'rgba(255,196,92,0.06)'
      g.lineWidth = 1
      for (let i = -FH; i < FW + FH; i += 10) {
        g.beginPath(); g.moveTo(i, 0); g.lineTo(i + FH, FH); g.moveTo(i, 0); g.lineTo(i - FH, FH); g.stroke()
      }
      snowDots(g, 611, 26, '#e8f0ff', 0.9)
      // banner
      const L = 13, R = 67, B = 116, N = 100
      g.save()
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6; g.shadowOffsetY = 2
      g.fillStyle = vgrad(g, [[0, '#d23a44'], [0.6, '#a82631'], [1, '#7a1720']])
      g.beginPath(); g.moveTo(L, 0); g.lineTo(R, 0); g.lineTo(R, B); g.lineTo(40, N); g.lineTo(L, B); g.closePath(); g.fill()
      g.restore()
      // cloth folds
      for (const [x, a] of [[22, 0.1], [40, 0.07], [58, 0.1]]) {
        const gr = g.createLinearGradient(x - 6, 0, x + 6, 0)
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)')
        g.fillStyle = gr
        g.fillRect(x - 6, 0, 12, B)
      }
      g.strokeStyle = '#ffc45c'; g.lineWidth = 1.4
      g.beginPath(); g.moveTo(L + 3, 0); g.lineTo(L + 3, B - 5); g.lineTo(40, N - 4); g.lineTo(R - 3, B - 5); g.lineTo(R - 3, 0); g.stroke()
      // laurel wreath
      const cx = 40, cy = 42, rad = 17
      glow(g, cx, cy, 30, 'rgba(255,196,92,0.28)')
      for (const side of [-1, 1]) {
        g.strokeStyle = '#c99428'; g.lineWidth = 1.2
        g.beginPath(); g.arc(cx, cy, rad, side < 0 ? Math.PI * 0.62 : Math.PI * 0.38, side < 0 ? Math.PI * 1.45 : -Math.PI * 0.45, side > 0); g.stroke()
        for (let k = 0; k < 8; k++) {
          const a = Math.PI / 2 + side * (0.28 + k * 0.29)
          const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad
          for (const out of [1, -1]) {
            g.save()
            g.translate(x, y)
            g.rotate(a + Math.PI / 2 * side + out * 0.55 * side)
            g.fillStyle = out > 0 ? '#ffd36b' : '#e0a526'
            g.beginPath(); g.ellipse(0, -3.4 * out, 1.7, 3.6, 0, 0, 7); g.fill()
            g.restore()
          }
        }
      }
      // monogram
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = '700 15px Georgia, "Times New Roman", serif'
      g.fillStyle = 'rgba(40,6,10,0.6)'
      g.fillText('LGS', cx + 0.8, cy + 1.6)
      const gold = g.createLinearGradient(0, cy - 8, 0, cy + 8)
      gold.addColorStop(0, '#fff1b8'); gold.addColorStop(0.5, '#ffc23d'); gold.addColorStop(1, '#d6862a')
      g.fillStyle = gold
      g.fillText('LGS', cx, cy + 0.8)
      star(g, cx, 15, 5, 2.1, '#ffd76a')
      glow(g, cx, 15, 9, 'rgba(255,230,160,0.5)')
      // ribbon across the banner
      const ry = 70
      g.fillStyle = '#b8862a'
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(40 + s * 30, ry + 2); g.lineTo(40 + s * 38, ry + 2); g.lineTo(40 + s * 35, ry + 7); g.lineTo(40 + s * 38, ry + 12); g.lineTo(40 + s * 30, ry + 12); g.fill()
      }
      g.fillStyle = vgrad(g, [[0, '#ffe08a'], [1, '#d9a23a']], ry, ry + 10)
      g.beginPath(); g.moveTo(9, ry); g.quadraticCurveTo(40, ry - 4, 71, ry); g.lineTo(71, ry + 10); g.quadraticCurveTo(40, ry + 6, 9, ry + 10); g.closePath(); g.fill()
      g.fillStyle = '#5a1219'
      g.font = '700 6px Georgia, serif'
      g.fillText('LA GRAN SERIE', 40, ry + 4.6, 54)
      g.fillStyle = '#ffd98f'
      g.font = '700 7px Georgia, serif'
      g.fillText('MMXXVI', 40, 89)
      // holly sprig where the banner hangs
      hollyLeaf(g, 40, 4, 9, Math.PI * 0.85)
      hollyLeaf(g, 40, 4, 9, Math.PI * 0.15)
      berries(g, 38.5, 2.5, 2)
    }
  }),

  // ---- general Minecraft: drawn with the game's own textures (see MC in makeAll) ----
  overworld: () => cape({
    edge: '#79553a', inner: '#4f3826',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#78a7ff'], [1, '#a9c8ff']], 0, 32)
      g.fillRect(0, 0, FW, 32)
      px(g, 46, 3, 28, 5, 'rgba(255,255,255,0.95)'); px(g, 52, 0, 14, 3, 'rgba(255,255,255,0.95)')
      const leaves = tinted('block/oak_leaves', FOLIAGE)
      for (const c of [0, 1, 2]) block(g, leaves, c * 16, 0)
      block(g, 'block/oak_log', 16, 16)
      block(g, tinted('block/short_grass', GRASS), 48, 16)
      block(g, 'block/poppy', 64, 16)
      const rows = [
        ['block/grass_block_side', 'block/grass_block_side', 'block/grass_block_side', 'block/grass_block_side', 'block/grass_block_side'],
        ['block/dirt', 'block/dirt', 'block/dirt', 'block/dirt', 'block/dirt'],
        ['block/stone', 'block/coal_ore', 'block/stone', 'block/stone', 'block/iron_ore'],
        ['block/iron_ore', 'block/stone', 'block/stone', 'block/lapis_ore', 'block/stone'],
        ['block/deepslate', 'block/deepslate_diamond_ore', 'block/deepslate', 'block/deepslate_redstone_ore', 'block/deepslate'],
        ['block/bedrock', 'block/bedrock', 'block/deepslate', 'block/bedrock', 'block/bedrock']
      ]
      rows.forEach((row, j) => row.forEach((t, i) => block(g, t, i * 16, 32 + j * 16)))
    }
  }),
  beehive: () => cape({
    edge: '#b5852f', inner: '#7a5520',
    art(g) {
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) block(g, 'block/honeycomb_block', i * 16, j * 16)
      dim(g, 0.18)
      block(g, 'block/beehive_front_honey', 24, 8, 32)
      // the bee, front view from its entity texture: face, wings, antennae
      glow(g, 40, 84, 30, 'rgba(255,240,170,0.55)')
      const bee = mc('entity/bee/bee')
      g.imageSmoothingEnabled = false
      g.save(); g.translate(22, 70); g.rotate(-0.35); g.drawImage(bee, 0, 18, 9, 6, -18, -12, 18, 12); g.restore()
      g.save(); g.translate(58, 70); g.rotate(0.35); g.scale(-1, 1); g.drawImage(bee, 0, 18, 9, 6, -18, -12, 18, 12); g.restore()
      g.drawImage(bee, 10, 10, 7, 7, 26, 66, 28, 28)
      g.drawImage(bee, 2, 0, 1, 2, 31, 58, 4, 8)
      g.drawImage(bee, 2, 0, 1, 2, 45, 58, 4, 8)
      g.imageSmoothingEnabled = true
    }
  }),
  diamond: () => cape({
    edge: '#6f6f6f', inner: '#444444',
    art(g) {
      const ore = { '0,1': 'block/diamond_ore', '4,3': 'block/diamond_ore', '1,6': 'block/deepslate_diamond_ore', '4,5': 'block/deepslate_diamond_ore', '2,7': 'block/deepslate_diamond_ore' }
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) block(g, ore[`${i},${j}`] ?? (j < 5 ? 'block/stone' : 'block/deepslate'), i * 16, j * 16)
      const vig = g.createRadialGradient(40, 60, 18, 40, 60, 80)
      vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.55)')
      g.fillStyle = vig; g.fillRect(0, 0, FW, FH)
      glow(g, 40, 58, 38, 'rgba(110,240,255,0.6)')
      block(g, 'item/diamond', 16, 34, 48)
      sparkle(g, 26, 38, 4, '#ffffff'); sparkle(g, 58, 70, 3, '#dfffff')
    }
  }),
  cherry: () => cape({
    edge: '#e3a3c3', inner: '#8a4a6a',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#78a7ff'], [1, '#b5d3ff']], 0, 96)
      g.fillRect(0, 0, FW, 96)
      px(g, 50, 60, 24, 4, 'rgba(255,255,255,0.9)')
      for (const [i, j] of [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [3, 2], [0, 2]]) block(g, 'block/cherry_leaves', i * 16, j * 16)
      for (let j = 2; j < 6; j++) block(g, 'block/cherry_log', 32, j * 16)
      // petals drifting down, the game's own particles
      const r = rng(2101)
      const petals = ['particle/cherry_0', 'particle/cherry_4', 'particle/cherry_8']
      for (let k = 0; k < 16; k++) block(g, petals[k % 3], Math.round(r() * 74), 48 + Math.round(r() * 40), 6)
      for (let i = 0; i < 5; i++) block(g, 'block/grass_block_side', i * 16, 96)
      for (let i = 0; i < 5; i++) block(g, 'block/dirt', i * 16, 112)
      // pink petals on the grass, seen from the side
      for (let k = 0; k < 12; k++) px(g, Math.round(r() * 76), 94 + Math.round(r() * 2), 3, 2, ['#f5a3c7', '#e886b2', '#fcc4dc'][k % 3])
    }
  }),
  copper: () => cape({
    edge: '#c06a4b', inner: '#3e8f77',
    art(g) {
      const stages = ['block/cut_copper', 'block/exposed_cut_copper', 'block/weathered_cut_copper', 'block/oxidized_cut_copper']
      const ahead = new Set(['3,1', '0,3', '4,3', '2,5'])
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) block(g, stages[Math.min(3, (j >> 1) + (ahead.has(`${i},${j}`) ? 1 : 0))], i * 16, j * 16)
      glow(g, 40, 64, 40, 'rgba(255,200,120,0.55)')
      block(g, 'block/copper_bulb_lit', 24, 48, 32)
    }
  }),
  ender: () => cape({
    edge: '#1c3a33', inner: '#0b1a17',
    art(g) {
      // the end portal's look: dark sky with layers of its star texture, each tinted and shifted
      block(g, 'environment/end_sky', 0, 0, 128)
      block(g, 'environment/end_sky', 0, 0, 128)
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, FW, FH)
      const stars = mc('entity/end_portal/end_portal')
      const cols = ['#1f7a72', '#2f9e8a', '#4cbfa6', '#2a5f86', '#5b4fa0', '#8ad8c4']
      g.globalCompositeOperation = 'lighter'
      cols.forEach((c, k) => {
        const t = tintedImg(stars, c)
        const s = 128 + k * 24
        g.globalAlpha = 0.55
        g.imageSmoothingEnabled = false
        g.drawImage(t, -k * 17, -k * 11, s, s)
      })
      g.globalAlpha = 1
      g.imageSmoothingEnabled = true
      g.globalCompositeOperation = 'source-over'
      for (let i = 0; i < 5; i++) block(g, 'block/end_portal_frame_side', i * 16, 112)
      glow(g, 40, 56, 40, 'rgba(70,230,190,0.5)')
      block(g, 'item/ender_eye', 16, 32, 48)
    }
  }),
  redstone: () => cape({
    edge: '#9e9e9e', inner: '#5c5c5c',
    art(g) {
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) block(g, 'block/smooth_stone', i * 16, j * 16)
      dim(g, 0.35)
      // dust at full power, tinted the way the game does (power 15 = #ff3300)
      const dot = tinted('block/redstone_dust_dot', REDSTONE), line = tinted('block/redstone_dust_line0', REDSTONE)
      const net = { '2,1': 'NS', '2,2': 'NWE', '1,2': 'WE', '0,2': 'ES', '3,2': 'WE', '4,2': 'WS', '0,3': 'NS', '4,3': 'NS', '0,4': 'NE', '1,4': 'WE', '3,4': 'WE', '4,4': 'NW' }
      for (const [k, dirs] of Object.entries(net)) {
        const [i, j] = k.split(',').map(Number)
        const x = i * 16, y = j * 16
        glow(g, x + 8, y + 8, 11, 'rgba(255,50,0,0.25)')
        if (dirs.length > 2 || dirs === 'NE' || dirs === 'NW' || dirs === 'ES' || dirs === 'WS') block(g, dot, x, y)
        if (dirs.includes('N') || dirs.includes('S')) {
          g.save(); g.beginPath(); g.rect(x, dirs.includes('N') ? y : y + 8, 16, dirs.includes('N') && dirs.includes('S') ? 16 : 8); g.clip(); block(g, line, x, y); g.restore()
        }
        if (dirs.includes('W') || dirs.includes('E')) {
          g.save(); g.beginPath(); g.rect(dirs.includes('W') ? x : x + 8, y, dirs.includes('W') && dirs.includes('E') ? 16 : 8, 16); g.clip()
          g.translate(x + 8, y + 8); g.rotate(Math.PI / 2); block(g, line, -8, -8); g.restore()
        }
      }
      block(g, 'block/repeater_on', 32, 64)
      glow(g, 40, 10, 16, 'rgba(255,60,20,0.55)')
      block(g, 'block/redstone_torch', 32, 0)
      glow(g, 40, 102, 34, 'rgba(255,200,120,0.6)')
      block(g, 'block/redstone_lamp_on', 24, 82, 32)
    }
  }),
  ocean: () => cape({
    edge: '#4f8f84', inner: '#2b5a52',
    art(g) {
      const rows = ['block/prismarine', 'block/prismarine_bricks', 'block/dark_prismarine', 'block/prismarine_bricks', 'block/prismarine_bricks', 'block/dark_prismarine', 'block/prismarine', 'block/prismarine']
      const lanterns = new Set(['2,3', '0,7', '4,7'])
      rows.forEach((t, j) => { for (let i = 0; i < 5; i++) block(g, lanterns.has(`${i},${j}`) ? 'block/sea_lantern' : t, i * 16, j * 16) })
      // underwater: a blue wash, light from the surface, bubbles
      g.fillStyle = 'rgba(30,70,170,0.22)'; g.fillRect(0, 0, FW, FH)
      for (const k of lanterns) { const [i, j] = k.split(',').map(Number); glow(g, i * 16 + 8, j * 16 + 8, 26, 'rgba(200,255,250,0.5)') }
      g.globalCompositeOperation = 'lighter'
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(160,230,255,0.07)'; g.beginPath(); g.moveTo(6 + k * 22, 0); g.lineTo(16 + k * 22, 0); g.lineTo(2 + k * 22, FH); g.lineTo(-10 + k * 22, FH); g.fill() }
      g.globalCompositeOperation = 'source-over'
      const r = rng(2401)
      for (let k = 0; k < 10; k++) block(g, 'particle/bubble', Math.round(r() * 70), Math.round(r() * 100), 8 + (k % 2) * 4)
    }
  }),
  nether: () => cape({
    edge: '#1b1029', inner: '#0c0714',
    art(g) {
      g.fillStyle = '#2a0a52'; g.fillRect(0, 0, FW, FH)
      for (let j = 1; j < 7; j++) for (let i = 1; i < 4; i++) block(g, 'block/nether_portal', i * 16, j * 16)
      g.globalCompositeOperation = 'lighter'
      glow(g, 40, 64, 40, 'rgba(150,70,255,0.35)')
      g.globalCompositeOperation = 'source-over'
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) if (i === 0 || i === 4 || j === 0 || j === 7) block(g, 'block/obsidian', i * 16, j * 16)
      const r = rng(2501)
      for (let k = 0; k < 12; k++) px(g, 14 + Math.round(r() * 52), 14 + Math.round(r() * 100), 2, 2, ['#b77cff', '#e0c4ff', '#8a3dff'][k % 3])
    }
  }),
  sculk: () => cape({
    edge: '#0d3b44', inner: '#061a1f',
    art(g) {
      // sculk spreading up into the deepslate
      const spread = new Set(['0,3', '1,3', '3,3', '4,3', '1,2', '4,2'])
      for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) block(g, spread.has(`${i},${j}`) ? 'block/sculk' : 'block/deepslate', i * 16, j * 16)
      for (let j = 4; j < 8; j++) for (let i = 0; i < 5; i++) block(g, i === 4 && j === 6 ? 'block/sculk_catalyst_side_bloom' : 'block/sculk', i * 16, j * 16, 16, (i * 3 + j) % 4)
      dim(g, 0.25)
      glow(g, 40, 54, 30, 'rgba(40,220,235,0.4)')
      block(g, 'block/sculk_shrieker_side', 24, 32, 32)
    }
  }),

  // ---- winter, new ----
  cocoa: () => cape({
    edge: '#7d1b24', inner: '#4a1018',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#8e1f29'], [1, '#55111a']])
      g.fillRect(0, 0, FW, FH)
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1
      for (let y = 2; y < FH; y += 6) for (let x = 0; x < FW; x += 6) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3, y + 3); g.lineTo(x + 6, y); g.stroke() }
      for (const [x, y] of [[12, 14], [68, 22], [10, 108], [70, 112]]) snowflake(g, x, y, 6, 'rgba(255,255,255,0.35)', 1.2)
      glow(g, 40, 74, 40, 'rgba(255,190,120,0.35)')
      // steam
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2.2; g.lineCap = 'round'
      for (const x of [32, 42, 50]) { g.beginPath(); g.moveTo(x, 54); g.bezierCurveTo(x - 6, 44, x + 6, 36, x, 26); g.stroke() }
      // saucer
      g.fillStyle = '#d8d2c6'; g.beginPath(); g.ellipse(40, 104, 30, 6, 0, 0, 7); g.fill()
      // mug
      g.strokeStyle = '#efe9de'; g.lineWidth = 5
      g.beginPath(); g.arc(58, 78, 10, -Math.PI / 2, Math.PI / 2); g.stroke()
      g.fillStyle = vgrad(g, [[0, '#ffffff'], [1, '#d9d2c4']], 58, 102)
      g.beginPath(); g.moveTo(18, 58); g.lineTo(62, 58); g.lineTo(59, 98); g.quadraticCurveTo(40, 104, 21, 98); g.closePath(); g.fill()
      g.fillStyle = '#c8323c'; g.fillRect(19, 74, 42, 8)
      g.fillStyle = '#2f9b55'; for (let x = 22; x < 60; x += 8) g.fillRect(x, 76, 3, 4)
      g.fillStyle = '#5a321c'; g.beginPath(); g.ellipse(40, 58, 22, 4.5, 0, 0, 7); g.fill()
      g.fillStyle = '#7a4628'; g.beginPath(); g.ellipse(40, 58, 18, 3, 0, 0, 7); g.fill()
      for (const [x, y, a] of [[32, 55, 0.3], [41, 54, -0.2], [48, 56, 0.5]]) { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#fffaf2'; g.fillRect(-3, -3, 6, 6); g.fillStyle = '#e6ded2'; g.fillRect(-3, 1, 6, 2); g.restore() }
      // candy cane
      g.lineWidth = 3.4; g.lineCap = 'round'
      g.strokeStyle = '#ffffff'; g.beginPath(); g.moveTo(24, 70); g.lineTo(18, 44); g.arc(13, 44, 5, 0, Math.PI, true); g.stroke()
      g.strokeStyle = '#d22f3a'; g.lineWidth = 3.4; g.setLineDash([2.5, 3]); g.beginPath(); g.moveTo(24, 70); g.lineTo(18, 44); g.arc(13, 44, 5, 0, Math.PI, true); g.stroke(); g.setLineDash([])
    }
  }),
  golem: () => cape({
    edge: '#1c3160', inner: '#0e1c3b',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0b1630'], [1, '#2a4478']])
      g.fillRect(0, 0, FW, FH)
      const r = rng(1601)
      for (let i = 0; i < 46; i++) px(g, Math.round(r() * 39) * 2, Math.round(r() * 55) * 2, 2, 2, `rgba(255,255,255,${0.4 + r() * 0.6})`)
      for (let i = 0; i < 5; i++) block(g, 'block/snow', i * 16, 112)
      // the snow golem, front view from its entity texture (3 px per texel), wearing its carved pumpkin
      const sg = mc('entity/snow_golem/snow_golem')
      g.imageSmoothingEnabled = false
      for (const s of [-1, 1]) {
        g.save(); g.translate(40 + s * 14, 58); g.rotate(s * 0.5); g.scale(s, 1)
        g.drawImage(sg, 34, 2, 12, 2, 0, -3, 36, 6)
        g.restore()
      }
      g.drawImage(sg, 12, 48, 12, 12, 22, 76, 36, 36)
      g.drawImage(sg, 10, 26, 10, 10, 25, 46, 30, 30)
      g.imageSmoothingEnabled = true
      block(g, 'block/carved_pumpkin', 25, 16, 30)
    }
  }),
  fox: () => cape({
    edge: '#13234a', inner: '#0b1630',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#08142e'], [1, '#213a66']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 1701, 55, '#ffffff', 1.1)
      glow(g, 18, 22, 26, 'rgba(255,248,220,0.45)')
      g.fillStyle = '#f6f0da'; g.beginPath(); g.arc(18, 22, 7, 0, 7); g.fill()
      g.fillStyle = '#08142e'; g.beginPath(); g.arc(21, 20, 6, 0, 7); g.fill()
      pineTree(g, 64, 96, 52, '#0f2f22', '#e8f2ff')
      pineTree(g, 76, 98, 34, '#0c271c', '#e8f2ff')
      g.fillStyle = '#e9f1fc'
      g.beginPath(); g.moveTo(0, 98); g.quadraticCurveTo(30, 90, FW, 100); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      // the sleeping fox
      g.save(); g.translate(43, 104); g.scale(1.45, 1.45); g.translate(-36, -104)
      const cx = 36, cy = 102
      g.fillStyle = 'rgba(120,150,200,0.35)'; g.beginPath(); g.ellipse(cx, cy + 9, 24, 4, 0, 0, 7); g.fill()
      g.fillStyle = vgrad(g, [[0, '#ffffff'], [1, '#d6e0ef']], cy - 14, cy + 10)
      g.beginPath(); g.ellipse(cx, cy, 20, 11, 0, 0, 7); g.fill()
      // tail curled around the front
      g.fillStyle = '#f4f8ff'
      g.beginPath(); g.moveTo(cx + 18, cy - 2); g.bezierCurveTo(cx + 28, cy + 12, cx - 6, cy + 16, cx - 20, cy + 6); g.bezierCurveTo(cx - 6, cy + 9, cx + 14, cy + 6, cx + 18, cy - 2); g.fill()
      g.fillStyle = '#dfe7f3'; g.beginPath(); g.ellipse(cx - 18, cy + 6, 4, 3, 0.3, 0, 7); g.fill()
      // head resting on the tail
      g.fillStyle = '#ffffff'
      g.beginPath(); g.ellipse(cx - 12, cy - 1, 9, 7, -0.15, 0, 7); g.fill()
      g.beginPath(); g.moveTo(cx - 18, cy + 1); g.lineTo(cx - 25, cy + 4); g.lineTo(cx - 16, cy + 5); g.fill()
      for (const [x, y, a] of [[cx - 16, cy - 7, -0.5], [cx - 8, cy - 8, 0.3]]) {
        g.save(); g.translate(x, y); g.rotate(a)
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(-3, 2); g.lineTo(0, -6); g.lineTo(3, 2); g.fill()
        g.fillStyle = '#c9b7c4'; g.beginPath(); g.moveTo(-1.5, 1); g.lineTo(0, -3.5); g.lineTo(1.5, 1); g.fill()
        g.restore()
      }
      g.strokeStyle = '#2a2f3a'; g.lineWidth = 1; g.lineCap = 'round'
      g.beginPath(); g.arc(cx - 15, cy - 1, 1.8, 0.2, Math.PI - 0.2); g.stroke()
      g.beginPath(); g.arc(cx - 9, cy - 1.5, 1.8, 0.2, Math.PI - 0.2); g.stroke()
      g.fillStyle = '#1a1f2a'; g.beginPath(); g.arc(cx - 25, cy + 3.5, 1.3, 0, 7); g.fill()
      g.fillStyle = 'rgba(220,235,255,0.85)'; g.font = '700 7px "Segoe UI", sans-serif'; g.textAlign = 'left'
      g.fillText('z', cx - 22, cy - 14); g.font = '700 9px "Segoe UI", sans-serif'; g.fillText('z', cx - 18, cy - 21)
      g.restore()
    }
  }),

  // ---- McLauncher ----
  advent: () => cape({
    edge: '#5a3a22', inner: '#3a2414',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#6b4528'], [1, '#4a2e18']])
      g.fillRect(0, 0, FW, FH)
      noise(g, 1801, 0.12, 2)
      g.fillStyle = vgrad(g, [[0, '#0e1a3a'], [1, '#13234a']])
      g.fillRect(4, 4, FW - 8, FH - 8)
      g.fillStyle = '#ffc45c'
      g.font = '700 8px Georgia, serif'
      g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText('ADVENT', 40, 11)
      const cols = ['#b5262f', '#1f6b34', '#2a4478', '#b8862a']
      const r = rng(1802)
      const open = new Set([1, 2, 3, 5, 6, 9, 13])
      const loot = ['#ffd76a', '#7cffc4', '#ff8ad0', '#9fd3ff', '#ffb347', '#c4a1ff', '#7cff6b']
      for (let n = 0; n < 24; n++) {
        const c = n % 4, row = (n / 4) | 0
        const x = 6 + c * 17.5, y = 18 + row * 17.5, s = 15
        if (n === 23) {
          glow(g, x + s / 2, y + s / 2, 16, 'rgba(255,215,106,0.6)')
          g.fillStyle = '#ffc23d'; g.fillRect(x, y, s, s)
          star(g, x + s / 2, y + s / 2, 6, 2.6, '#fff3c4')
          continue
        }
        if (open.has(n + 1)) {
          g.fillStyle = '#060c1c'; g.fillRect(x, y, s, s)
          const lc = loot[(r() * loot.length) | 0]
          glow(g, x + s / 2, y + s / 2, 9, lc + '88')
          g.fillStyle = lc
          g.beginPath(); g.moveTo(x + s / 2, y + 3); g.lineTo(x + s - 4, y + s / 2); g.lineTo(x + s / 2, y + s - 3); g.lineTo(x + 4, y + s / 2); g.fill()
          g.fillStyle = cols[c]
          g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3, y + 2); g.lineTo(x - 3, y + s + 2); g.lineTo(x, y + s); g.fill()
          continue
        }
        g.fillStyle = cols[(c + row) % 4]
        g.fillRect(x, y, s, s)
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, s, 2)
        g.fillStyle = '#fff6e0'
        g.font = '700 7px "Segoe UI", sans-serif'
        g.fillText(String(n + 1), x + s / 2, y + s / 2 + 0.5)
      }
    }
  }),
}

// ---------------------------------------------------------------- hats
// Cubes in head space: x -4..4 (player's left is +x), y 0..8 from the neck up, z -4..4 with the face at +z.
const HATS = {
  antlers: [
    { from: [2.2, 8, -0.5], size: [1, 3, 1], color: '#8a5a32' },
    { from: [3.2, 10, -0.5], size: [2, 1, 1], color: '#8a5a32' },
    { from: [4.2, 11, -0.5], size: [1, 3, 1], color: '#9a6a3e' },
    { from: [2.2, 11, -0.5], size: [1, 2, 1], color: '#9a6a3e' },
    { from: [-3.2, 8, -0.5], size: [1, 3, 1], color: '#8a5a32' },
    { from: [-5.2, 10, -0.5], size: [2, 1, 1], color: '#8a5a32' },
    { from: [-5.2, 11, -0.5], size: [1, 3, 1], color: '#9a6a3e' },
    { from: [-3.2, 11, -0.5], size: [1, 2, 1], color: '#9a6a3e' },
    { from: [-4.4, 7.6, -1], size: [8.8, 0.8, 2], color: '#5a3a22' }
  ],
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

/** Pack each cube's Minecraft box-UV area into a 64x64 texture and paint it with a little pixel noise. */
function hatModel(name, cubes) {
  const T = 64
  const c = canvas(T, T)
  const g = c.getContext('2d')
  const r = rng(name.length * 97)
  let u = 0, v = 0, rowH = 0
  const out = []
  for (const cube of cubes) {
    const [w, h, d] = cube.size.map((s) => Math.ceil(s))
    const bw = 2 * (w + d)
    const bh = h + d
    if (u + bw > T) { u = 0; v += rowH; rowH = 0 }
    const paint = (x, y, fw, fh, col) => {
      for (let yy = 0; yy < fh; yy++) for (let xx = 0; xx < fw; xx++) {
        g.fillStyle = shade(col, 0.9 + r() * 0.2)
        g.fillRect(x + xx, y + yy, 1, 1)
      }
    }
    paint(u + d, v, w, d, cube.top ?? cube.color)          // top
    paint(u + d + w, v, w, d, shade(cube.color, 0.75).replace(/rgb\((\d+),(\d+),(\d+)\)/, (_, a, b, cc) => '#' + [a, b, cc].map((x) => (+x).toString(16).padStart(2, '0')).join(''))) // bottom
    paint(u, v + d, bw, h, cube.color)                      // sides
    out.push({ from: cube.from, size: cube.size, uv: [u, v] })
    u += bw
    rowH = Math.max(rowH, bh)
  }
  return { model: { texture: `hats/${name}.png`, textureSize: [T, T], cubes: out }, png: c.toDataURL('image/png') }
}

/** Small isometric icon of a hat, drawn back to front. */
function hatIcon(cubes) {
  const c = canvas(96, 96)
  const g = c.getContext('2d')
  const cos = Math.cos(Math.PI / 6), sin = Math.sin(Math.PI / 6)
  const raw = (x, y, z) => [(x - z) * cos, -y + (x + z) * sin]
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const cb of cubes) for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) {
    const [px, py] = raw(cb.from[0] + dx * cb.size[0], cb.from[1] + dy * cb.size[1], cb.from[2] + dz * cb.size[2])
    minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py)
  }
  const k = Math.min(80 / (maxX - minX), 80 / (maxY - minY))
  const P = (x, y, z) => { const [px, py] = raw(x, y, z); return [48 + (px - (minX + maxX) / 2) * k, 48 + (py - (minY + maxY) / 2) * k] }
  const sorted = [...cubes].sort((a, b) => (a.from[0] + a.from[2] - a.from[1] * 0.5) - (b.from[0] + b.from[2] - b.from[1] * 0.5))
  const poly = (pts, fill) => {
    g.fillStyle = fill
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.fill()
  }
  for (const cube of sorted) {
    const [x, y, z] = cube.from
    const [w, h, d] = cube.size
    const X = x + w, Y = y + h, Z = z + d
    poly([P(x, Y, z), P(X, Y, z), P(X, Y, Z), P(x, Y, Z)], cube.top ?? cube.color)
    poly([P(x, y, Z), P(X, y, Z), P(X, Y, Z), P(x, Y, Z)], shade(cube.color, 0.82))
    poly([P(X, y, z), P(X, y, Z), P(X, Y, Z), P(X, Y, z)], shade(cube.color, 0.64))
  }
  return c.toDataURL('image/png')
}

window.makeAll = async function (inputs) {
  const imgs = {}
  for (const [k, src] of Object.entries(inputs)) imgs[k] = await load(src)
  const files = {}
  for (const [k, img] of Object.entries(imgs)) if (k.startsWith('mc:')) MC[k.slice(3)] = img
  for (const [name, make] of Object.entries(CAPES)) {
    try {
      files[`capes/${name}.png`] = make(imgs)
    } catch (e) {
      console.warn(`cape ${name} skipped: ${e.message}`)
    }
  }
  for (const [name, cubes] of Object.entries(HATS)) {
    const { model, png } = hatModel(name, cubes)
    files[`hats/${name}.json`] = JSON.stringify(model, null, 1)
    files[`hats/${name}.png`] = png
    files[`icons/hat_${name}.png`] = hatIcon(cubes)
  }
  // Template for your own capes: the outer face is marked so you know where the art goes.
  files['capes/TEMPLATE.png'] = cape({
    edge: '#555', inner: '#333',
    art(g) {
      g.fillStyle = '#888'
      g.fillRect(0, 0, FW, FH)
      g.strokeStyle = '#fff'
      g.setLineDash([4, 4])
      g.strokeRect(2, 2, FW - 4, FH - 4)
      g.fillStyle = '#fff'
      g.font = '700 10px sans-serif'
      g.textAlign = 'center'
      g.fillText('OUTER FACE', 40, 60)
      g.fillText('80 x 128', 40, 74)
    }
  })
  return files
}
