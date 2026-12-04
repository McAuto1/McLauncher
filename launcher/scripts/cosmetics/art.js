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
  pine: () => cape({
    edge: '#123a26', inner: '#0b2418',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0f2f4a'], [0.6, '#123a2e'], [1, '#0c2a1c']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 3, 40, '#e8f2ff', 1.3)
      for (let row = 0; row < 4; row++) for (let i = 0; i < 4; i++) {
        pineTree(g, 8 + i * 22 + (row % 2) * 11, 36 + row * 30, 28, row % 2 ? '#2d7a4a' : '#256b40', '#e8f2ff')
      }
      noise(g, 4, 0.08)
    }
  }),
  snowfall: () => cape({
    edge: '#1c3160', inner: '#0e1c3b',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0b1630'], [1, '#2a4478']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 7, 140, '#ffffff', 2.4)
      snowflake(g, 40, 54, 18, '#dff0ff', 2.2)
      g.fillStyle = '#eef5ff'
      g.beginPath()
      g.moveTo(0, FH - 18)
      g.quadraticCurveTo(20, FH - 30, 40, FH - 20)
      g.quadraticCurveTo(62, FH - 10, FW, FH - 26)
      g.lineTo(FW, FH)
      g.lineTo(0, FH)
      g.fill()
    }
  }),
  holly: () => cape({
    edge: '#7d1b24', inner: '#5a1219',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#d03a44'], [1, '#8e1f29']])
      g.fillRect(0, 0, FW, FH)
      // knit texture
      g.strokeStyle = 'rgba(0,0,0,0.12)'
      g.lineWidth = 1
      for (let y = 0; y < FH; y += 4) for (let x = 0; x < FW; x += 6) {
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x + 3, y + 3)
        g.lineTo(x + 6, y)
        g.stroke()
      }
      hollyLeaf(g, 18, 64, 28, -0.5)
      hollyLeaf(g, 62, 64, 28, Math.PI + 0.5)
      hollyLeaf(g, 40, 76, 24, Math.PI / 2)
      berries(g, 36, 58, 6)
    }
  }),
  gingerbread: () => cape({
    edge: '#6b3f1d', inner: '#4f2d14',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#b8733a'], [1, '#8a5124']])
      g.fillRect(0, 0, FW, FH)
      noise(g, 9, 0.12)
      g.strokeStyle = '#fff6ea'
      g.lineWidth = 3
      g.lineJoin = 'round'
      for (const y of [12, FH - 12]) {
        g.beginPath()
        for (let x = -4; x <= FW + 4; x += 8) g.lineTo(x, y + ((x / 8) % 2 ? 4 : -4))
        g.stroke()
      }
      // gingerbread man
      const cx = 40, cy = 66
      g.fillStyle = '#c98546'
      g.beginPath(); g.arc(cx, cy - 22, 11, 0, Math.PI * 2); g.fill()
      g.beginPath(); g.ellipse(cx, cy + 4, 13, 18, 0, 0, Math.PI * 2); g.fill()
      g.lineCap = 'round'
      g.strokeStyle = '#c98546'; g.lineWidth = 9
      g.beginPath(); g.moveTo(cx - 10, cy - 4); g.lineTo(cx - 24, cy - 10); g.moveTo(cx + 10, cy - 4); g.lineTo(cx + 24, cy - 10)
      g.moveTo(cx - 6, cy + 18); g.lineTo(cx - 12, cy + 34); g.moveTo(cx + 6, cy + 18); g.lineTo(cx + 12, cy + 34); g.stroke()
      g.strokeStyle = '#fff6ea'; g.lineWidth = 1.8
      g.beginPath(); g.arc(cx, cy - 20, 5, 0.2, Math.PI - 0.2); g.stroke()
      for (const [x, y] of [[cx - 22, cy - 10], [cx + 22, cy - 10], [cx - 11, cy + 32], [cx + 11, cy + 32]]) {
        g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.stroke()
      }
      g.fillStyle = '#3a1d0c'
      g.beginPath(); g.arc(cx - 4, cy - 25, 1.6, 0, 7); g.arc(cx + 4, cy - 25, 1.6, 0, 7); g.fill()
      for (const [y, c] of [[cy - 2, '#d22f3a'], [cy + 6, '#2f9b55'], [cy + 14, '#d22f3a']]) {
        g.fillStyle = c; g.beginPath(); g.arc(cx, y, 2.4, 0, 7); g.fill()
      }
    }
  }),
  sweater: () => cape({
    edge: '#7d1b24', inner: '#5a1219',
    art(g) {
      g.fillStyle = '#b5262f'
      g.fillRect(0, 0, FW, FH)
      const band = (y, h, bg, fg, pattern) => {
        g.fillStyle = bg
        g.fillRect(0, y, FW, h)
        g.fillStyle = fg
        for (let x = 0; x < FW; x += 4) for (let yy = 0; yy < h; yy += 4) if (pattern((x / 4) | 0, (yy / 4) | 0)) g.fillRect(x, y + yy, 4, 4)
      }
      band(6, 16, '#1f6b34', '#f6f2ec', (x, y) => (x + y) % 4 === 0 || (x - y + 40) % 4 === 0)
      band(30, 28, '#f6f2ec', '#b5262f', (x, y) => [[2, 0], [1, 1], [3, 1], [0, 2], [4, 2], [1, 3], [3, 3], [2, 4], [2, 5], [2, 6]].some(([a, b]) => x % 5 === a && y === b))
      band(66, 12, '#b5262f', '#f6f2ec', (x, y) => y === 1 && x % 2 === 0)
      snowflake(g, 40, 96, 13, '#f6f2ec', 3)
      band(FH - 16, 12, '#1f6b34', '#ffd36b', (x, y) => (x + y) % 3 === 0)
      noise(g, 11, 0.1, 4)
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
  wrapped: () => cape({
    edge: '#145a2e', inner: '#0d3d1f',
    art(g) {
      g.fillStyle = '#1f7a40'
      g.fillRect(0, 0, FW, FH)
      const r = rng(17)
      for (let i = 0; i < 28; i++) star(g, r() * FW, r() * FH, 3 + r() * 2, 1.4, 'rgba(255,215,106,0.7)')
      g.fillStyle = vgrad(g, [[0, '#ffe08a'], [1, '#c99428']], 0, FH)
      g.fillRect(34, 0, 12, FH)
      g.fillRect(0, 52, FW, 12)
      g.fillStyle = '#ffd76a'
      for (const s of [-1, 1]) {
        g.beginPath()
        g.ellipse(40 + s * 11, 50, 12, 7, s * 0.5, 0, Math.PI * 2)
        g.fill()
      }
      g.fillStyle = '#c99428'
      g.beginPath(); g.arc(40, 52, 5, 0, 7); g.fill()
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
  fireplace: () => cape({
    edge: '#5a2a1c', inner: '#3a1a10',
    art(g) {
      g.fillStyle = '#7a3a26'
      g.fillRect(0, 0, FW, FH)
      for (let y = 0; y < FH; y += 10) for (let x = (y / 10) % 2 ? -10 : 0; x < FW; x += 20) {
        g.fillStyle = ['#8e4630', '#7f3d29', '#9a5038'][((x + y) / 10) % 3 | 0]
        g.fillRect(x + 1, y + 1, 18, 8)
      }
      g.fillStyle = '#1a0c06'
      g.beginPath()
      g.moveTo(14, FH - 8); g.lineTo(14, 58); g.quadraticCurveTo(40, 40, 66, 58); g.lineTo(66, FH - 8); g.fill()
      glow(g, 40, 100, 40, 'rgba(255,150,40,0.9)')
      for (const [c, s] of [['#ff5a1f', 1], ['#ffb347', 0.7], ['#fff0b0', 0.4]]) {
        g.fillStyle = c
        g.beginPath()
        g.moveTo(22, FH - 14)
        g.quadraticCurveTo(26 + 4 * s, 110 - 30 * s, 34, 76 + (1 - s) * 30)
        g.quadraticCurveTo(38, 96, 42, 70 + (1 - s) * 30)
        g.quadraticCurveTo(48, 98, 54, 80 + (1 - s) * 30)
        g.quadraticCurveTo(60, 104 - 10 * s, 58, FH - 14)
        g.fill()
      }
      g.fillStyle = '#4a2a16'
      g.fillRect(20, FH - 16, 40, 6)
      g.fillStyle = '#2a1a0e'
      g.fillRect(8, 50, 64, 6)
      for (const [x, c] of [[18, '#c8323c'], [30, '#2f9b55'], [50, '#c8323c'], [62, '#2f9b55']]) {
        g.fillStyle = c
        g.fillRect(x - 4, 56, 8, 14)
        g.fillStyle = '#f6f2ec'
        g.fillRect(x - 4, 56, 8, 4)
      }
    }
  }),
  village: () => cape({
    edge: '#13234a', inner: '#0b1630',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#050b1c'], [0.7, '#1a2c55'], [1, '#2b3f6b']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 23, 50, '#ffffff', 1)
      glow(g, 58, 24, 24, 'rgba(255,248,220,0.5)')
      g.fillStyle = '#f6f0da'
      g.beginPath(); g.arc(58, 24, 9, 0, 7); g.fill()
      g.fillStyle = '#e9f1fc'
      g.beginPath(); g.moveTo(0, 104); g.quadraticCurveTo(40, 92, FW, 102); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      house(g, 8, 108, 22, 18, '#5a3a24', '#3a2414')
      house(g, 46, 106, 26, 22, '#6b4528', '#3a2414')
      house(g, 30, 116, 16, 12, '#4f3320', '#2e1c10')
      pineTree(g, 72, 118, 24, '#123a26', '#e8f2ff')
      pineTree(g, 4, 120, 18, '#123a26', '#e8f2ff')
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
  sleigh: () => cape({
    edge: '#0b1630', inner: '#060d1f',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#050b1c'], [1, '#203760']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 31, 70, '#ffffff', 1)
      glow(g, 40, 50, 46, 'rgba(255,240,200,0.55)')
      g.fillStyle = '#fbf4dc'
      g.beginPath(); g.arc(40, 50, 26, 0, 7); g.fill()
      g.fillStyle = 'rgba(200,190,160,0.35)'
      g.beginPath(); g.arc(48, 58, 5, 0, 7); g.arc(32, 44, 3, 0, 7); g.fill()
      // silhouette: reindeer + sleigh crossing the moon
      g.fillStyle = '#0a1226'
      const deer = (x, y) => {
        g.fillRect(x, y, 10, 4)
        g.fillRect(x + 9, y - 4, 3, 5)
        g.fillRect(x + 1, y + 4, 1.5, 5); g.fillRect(x + 8, y + 4, 1.5, 5)
        g.fillRect(x + 10, y - 7, 1, 4); g.fillRect(x + 12, y - 8, 1, 4)
      }
      deer(44, 46); deer(56, 42)
      g.beginPath()
      g.moveTo(14, 54); g.lineTo(36, 54); g.quadraticCurveTo(40, 46, 36, 44); g.lineTo(18, 46); g.lineTo(16, 40); g.lineTo(12, 40); g.closePath(); g.fill()
      g.strokeStyle = '#0a1226'; g.lineWidth = 1.5
      g.beginPath(); g.moveTo(10, 58); g.lineTo(38, 58); g.quadraticCurveTo(42, 58, 42, 55); g.moveTo(36, 50); g.lineTo(46, 48); g.stroke()
      g.fillStyle = '#e9f1fc'
      g.beginPath(); g.moveTo(0, 112); g.quadraticCurveTo(40, 100, FW, 110); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      for (let i = 0; i < 5; i++) pineTree(g, 8 + i * 17, 120, 22 + (i % 2) * 6, '#0f2f22', '#e8f2ff')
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
  lgs: () => cape({
    edge: '#8e1f29', inner: '#5a1219',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0b1630'], [1, '#13234a']])
      g.fillRect(0, 0, FW, FH)
      g.fillStyle = '#c8323c'
      g.fillRect(0, 0, FW, 10)
      g.fillRect(0, FH - 10, FW, 10)
      g.fillStyle = '#ffc45c'
      g.fillRect(0, 10, FW, 2)
      g.fillRect(0, FH - 12, FW, 2)
      glow(g, 40, 56, 34, 'rgba(255,196,92,0.4)')
      pineTree(g, 40, 84, 56, '#1f6b3e', '#eef5ff')
      star(g, 40, 30, 7, 3, '#ffd76a')
      const r = rng(37)
      for (let i = 0; i < 14; i++) {
        g.fillStyle = ['#ff4b4b', '#ffd34d', '#4dd2ff', '#7cff6b'][i % 4]
        g.beginPath(); g.arc(28 + r() * 24, 44 + r() * 34, 1.6, 0, 7); g.fill()
      }
      g.fillStyle = '#ffd98f'
      g.font = '700 13px Georgia, serif'
      g.textAlign = 'center'
      g.fillText('LA GRAN', 40, 102)
      g.fillText('SERIE', 40, 115)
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
  // ---- the five extra slots (custom-1..5): replace any PNG with your own art, same layout as TEMPLATE.png ----
  'custom-1': () => cape({ // Snow Globe
    edge: '#5a3a22', inner: '#16264a',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#101c3c'], [1, '#243a6c']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 101, 26, '#cfe2ff', 0.8)
      // glass
      g.save()
      g.beginPath(); g.arc(40, 58, 32, 0, 7); g.clip()
      g.fillStyle = vgrad(g, [[0, '#2b4c8c'], [1, '#6f9ad6']], 26, 90)
      g.fillRect(0, 0, FW, FH)
      g.fillStyle = '#eef5ff'
      g.beginPath(); g.ellipse(40, 84, 34, 12, 0, 0, 7); g.fill()
      house(g, 22, 80, 18, 12, '#8b4a2b', '#5a2a18')
      pineTree(g, 54, 82, 26, '#1d5a3a', '#eef5ff')
      snowDots(g, 103, 40, '#ffffff', 1.4)
      g.restore()
      // shine and rim
      g.strokeStyle = 'rgba(220,240,255,0.8)'; g.lineWidth = 2
      g.beginPath(); g.arc(40, 58, 32, 0, 7); g.stroke()
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.lineCap = 'round'
      g.beginPath(); g.arc(40, 58, 25, Math.PI * 1.1, Math.PI * 1.4); g.stroke()
      // wooden base
      g.fillStyle = vgrad(g, [[0, '#a8683a'], [1, '#5a3a22']], 86, 104)
      g.beginPath(); g.moveTo(16, 104); g.lineTo(64, 104); g.lineTo(58, 88); g.lineTo(22, 88); g.closePath(); g.fill()
      g.fillStyle = '#ffd36b'
      g.fillRect(28, 94, 24, 3)
    }
  }),
  'custom-2': () => cape({ // Christmas Lights
    edge: '#101626', inner: '#0a0f1c',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0c1324'], [1, '#18223c']])
      g.fillRect(0, 0, FW, FH)
      noise(g, 202, 0.05)
      const cols = ['#ff4d5a', '#ffd23f', '#4fd06a', '#4da3ff', '#ff8a3d', '#c77dff']
      for (let row = 0; row < 4; row++) {
        const y0 = 14 + row * 30
        g.strokeStyle = '#1d2a1d'; g.lineWidth = 1.5
        g.beginPath(); g.moveTo(-2, y0); g.quadraticCurveTo(20, y0 + 14, 40, y0 + 4); g.quadraticCurveTo(60, y0 - 6, 82, y0 + 8); g.stroke()
        for (let i = 0; i < 6; i++) {
          const x = 6 + i * 14 + (row % 2) * 6
          const t = x / 80
          const y = y0 + (t < 0.5 ? 10 * Math.sin(t * Math.PI * 2) : -6 * Math.sin((t - 0.5) * Math.PI * 2)) + 3
          const c = cols[(i + row * 2) % cols.length]
          glow(g, x, y + 4, 11, c + '88')
          g.fillStyle = '#2a332a'; g.fillRect(x - 1.5, y - 1, 3, 3)
          g.fillStyle = c
          g.beginPath(); g.ellipse(x, y + 5, 2.6, 4, 0, 0, 7); g.fill()
          g.fillStyle = 'rgba(255,255,255,0.7)'
          g.beginPath(); g.arc(x - 0.8, y + 3.5, 0.9, 0, 7); g.fill()
        }
      }
    }
  }),
  'custom-3': () => cape({ // Rudolph
    edge: '#4a2c18', inner: '#2a1a10',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0a1a33'], [1, '#1e3d66']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 303, 50, '#ffffff', 1.1)
      // antlers
      g.strokeStyle = '#d9b483'; g.lineWidth = 3.5; g.lineCap = 'round'; g.lineJoin = 'round'
      for (const s of [-1, 1]) {
        g.beginPath()
        g.moveTo(40 + s * 10, 44); g.lineTo(40 + s * 20, 24); g.lineTo(40 + s * 22, 10)
        g.moveTo(40 + s * 16, 32); g.lineTo(40 + s * 28, 26)
        g.moveTo(40 + s * 20, 24); g.lineTo(40 + s * 30, 14)
        g.stroke()
      }
      // ears
      g.fillStyle = '#8a5530'
      for (const s of [-1, 1]) { g.beginPath(); g.ellipse(40 + s * 19, 52, 9, 4, s * -0.5, 0, 7); g.fill() }
      // head
      g.fillStyle = vgrad(g, [[0, '#a8683a'], [1, '#7a4626']], 40, 100)
      g.beginPath(); g.ellipse(40, 64, 16, 22, 0, 0, 7); g.fill()
      g.fillStyle = '#d9b483'
      g.beginPath(); g.ellipse(40, 80, 11, 9, 0, 0, 7); g.fill()
      // eyes
      g.fillStyle = '#1a0f08'
      g.beginPath(); g.arc(33, 58, 2.6, 0, 7); g.arc(47, 58, 2.6, 0, 7); g.fill()
      g.fillStyle = '#fff'
      g.beginPath(); g.arc(33.8, 57.2, 0.9, 0, 7); g.arc(47.8, 57.2, 0.9, 0, 7); g.fill()
      // the nose
      glow(g, 40, 78, 22, 'rgba(255,60,60,0.75)')
      g.fillStyle = '#ff3b3b'
      g.beginPath(); g.arc(40, 78, 6, 0, 7); g.fill()
      g.fillStyle = 'rgba(255,255,255,0.75)'
      g.beginPath(); g.arc(38, 76, 1.8, 0, 7); g.fill()
      // scarf
      g.fillStyle = '#2f8a3e'
      g.fillRect(24, 92, 32, 7)
      g.fillStyle = '#c8323c'
      for (let x = 26; x < 56; x += 8) g.fillRect(x, 92, 3, 7)
      g.fillStyle = '#e9f1fc'
      g.beginPath(); g.moveTo(0, 116); g.quadraticCurveTo(40, 106, FW, 116); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
    }
  }),
  'custom-4': () => cape({ // Ender Ornaments
    edge: '#1a0f26', inner: '#0e0818',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#0b0614'], [1, '#2a1640']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 404, 40, '#e7c8ff', 0.9)
      // end stone ground with a little chorus tree
      g.fillStyle = '#d9d59a'
      g.beginPath(); g.moveTo(0, 112); g.quadraticCurveTo(40, 104, FW, 112); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
      g.fillStyle = 'rgba(120,110,60,0.35)'
      for (let i = 0; i < 9; i++) g.fillRect(4 + i * 9, 116 + (i % 3) * 3, 3, 2)
      g.strokeStyle = '#8b5fa8'; g.lineWidth = 3
      g.beginPath(); g.moveTo(62, 110); g.lineTo(62, 92); g.lineTo(70, 92); g.lineTo(70, 84); g.moveTo(62, 98); g.lineTo(55, 98); g.lineTo(55, 88); g.stroke()
      g.fillStyle = '#d7a8f0'
      for (const [x, y] of [[70, 82], [55, 86], [62, 90]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill() }
      // ender pearls hanging like baubles
      const pearl = (x, y, r) => {
        g.strokeStyle = 'rgba(200,170,255,0.5)'; g.lineWidth = 1
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - r - 2); g.stroke()
        g.fillStyle = '#c9a84a'; g.fillRect(x - 2, y - r - 3, 4, 3)
        glow(g, x, y, r * 2.2, 'rgba(60,200,170,0.45)')
        const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r)
        gr.addColorStop(0, '#9ff5e0'); gr.addColorStop(0.45, '#1e8f78'); gr.addColorStop(1, '#0b3b34')
        g.fillStyle = gr
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
        g.fillStyle = '#0a1f1b'
        g.beginPath(); g.ellipse(x, y, r * 0.42, r * 0.22, 0, 0, 7); g.fill()
      }
      pearl(16, 34, 8); pearl(40, 52, 11); pearl(64, 28, 7); pearl(28, 76, 6)
      star(g, 52, 70, 4, 1.6, '#f1d9ff')
    }
  }),
  'custom-5': () => cape({ // New Year Fireworks
    edge: '#0a0f22', inner: '#060a18',
    art(g) {
      g.fillStyle = vgrad(g, [[0, '#04081a'], [1, '#18214a']])
      g.fillRect(0, 0, FW, FH)
      snowDots(g, 505, 40, '#ffffff', 0.8)
      const burst = (x, y, r, c, n, seed) => {
        const rr = rng(seed)
        glow(g, x, y, r * 1.4, c + '55')
        g.strokeStyle = c; g.lineCap = 'round'
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rr() * 0.2
          const l = r * (0.75 + rr() * 0.25)
          g.lineWidth = 1.4
          g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke()
          g.fillStyle = '#fff'
          g.beginPath(); g.arc(x + Math.cos(a) * l, y + Math.sin(a) * l, 1, 0, 7); g.fill()
        }
      }
      burst(26, 30, 20, '#ffc23d', 16, 1)
      burst(58, 46, 17, '#ff4d5a', 14, 2)
      burst(30, 70, 13, '#4fd06a', 12, 3)
      burst(62, 16, 9, '#7cc8ff', 10, 4)
      glow(g, 40, 100, 26, 'rgba(255,200,80,0.35)')
      g.fillStyle = '#ffd36b'
      g.font = '900 17px Georgia, serif'
      g.textAlign = 'center'
      g.fillText('2027', 40, 106)
      g.fillStyle = '#0a1226'
      g.beginPath(); g.moveTo(0, 122); g.lineTo(10, 114); g.lineTo(14, 118); g.lineTo(24, 110); g.lineTo(34, 120); g.lineTo(50, 112); g.lineTo(62, 119); g.lineTo(72, 111); g.lineTo(FW, 117); g.lineTo(FW, FH); g.lineTo(0, FH); g.fill()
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
  })
}

// ---------------------------------------------------------------- hats
// Cubes in head space: x -4..4 (player's left is +x), y 0..8 from the neck up, z -4..4 with the face at +z.
const HATS = {
  santa: [
    { from: [-4.5, 6.2, -4.5], size: [9, 2, 9], color: '#f2efe8' },
    { from: [-4, 8.2, -4], size: [8, 2, 8], color: '#c8323c' },
    { from: [-3, 10.2, -3.5], size: [6, 2, 6], color: '#c8323c' },
    { from: [-2, 12.2, -4], size: [4, 2, 4], color: '#b52a34' },
    { from: [-1, 13.2, -6], size: [2, 2, 3], color: '#b52a34' },
    { from: [-1.5, 12.2, -8.5], size: [3, 3, 3], color: '#f6f3ec' }
  ],
  beanie: [
    { from: [-4.5, 6, -4.5], size: [9, 3, 9], color: '#1f6b34', top: '#1f6b34' },
    { from: [-4.2, 9, -4.2], size: [8.4, 2, 8.4], color: '#c8323c' },
    { from: [-3, 11, -3], size: [6, 1, 6], color: '#c8323c' },
    { from: [-1.5, 12, -1.5], size: [3, 3, 3], color: '#f6f3ec' }
  ],
  elf: [
    { from: [-4.5, 6.2, -4.5], size: [9, 2, 9], color: '#c8323c' },
    { from: [-4, 8.2, -4], size: [8, 2, 8], color: '#2f9b55' },
    { from: [-3, 10.2, -3], size: [6, 2, 6], color: '#2f9b55' },
    { from: [-2, 12.2, -2.5], size: [4, 2, 4], color: '#278a4a' },
    { from: [-1.5, 14.2, -2.5], size: [3, 2, 3], color: '#278a4a' },
    { from: [-1, 16.2, -3.5], size: [2, 2, 2], color: '#227a40' },
    { from: [-1, 15.2, -5.5], size: [2, 2, 2], color: '#ffc23d' }
  ],
  wreath: [
    { from: [-4.8, 7.4, 3.6], size: [9.6, 1.8, 1.2], color: '#1f6b34' },
    { from: [-4.8, 7.4, -4.8], size: [9.6, 1.8, 1.2], color: '#1f6b34' },
    { from: [3.6, 7.4, -3.6], size: [1.2, 1.8, 7.2], color: '#278a4a' },
    { from: [-4.8, 7.4, -3.6], size: [1.2, 1.8, 7.2], color: '#278a4a' },
    { from: [-2.5, 8.2, 4.6], size: [1, 1, 1], color: '#e0303c' },
    { from: [-1.2, 8.8, 4.6], size: [1, 1, 1], color: '#e0303c' },
    { from: [1.8, 8.3, 4.6], size: [1, 1, 1], color: '#e0303c' },
    { from: [4.6, 8.4, 0.5], size: [1, 1, 1], color: '#e0303c' },
    { from: [-5.6, 8.4, -1.5], size: [1, 1, 1], color: '#e0303c' }
  ],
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
  tophat: [
    { from: [-5, 8, -5], size: [10, 1, 10], color: '#1b1b22' },
    { from: [-3.5, 9, -3.5], size: [7, 5, 7], color: '#22222b' },
    { from: [-3.6, 9.3, -3.6], size: [7.2, 1.3, 7.2], color: '#c8323c' },
    { from: [2.2, 10.4, 3.4], size: [1.4, 1.2, 0.6], color: '#2f9b55' },
    { from: [3, 10.8, 3.5], size: [0.8, 0.8, 0.6], color: '#e0303c' }
  ],
  halo: [
    { from: [-4, 10.5, 3.4], size: [8, 0.8, 0.8], color: '#ffd76a' },
    { from: [-4, 10.5, -4.2], size: [8, 0.8, 0.8], color: '#ffd76a' },
    { from: [3.4, 10.5, -3.4], size: [0.8, 0.8, 6.8], color: '#ffc23d' },
    { from: [-4.2, 10.5, -3.4], size: [0.8, 0.8, 6.8], color: '#ffc23d' },
    { from: [-0.7, 11, 3.2], size: [1.4, 1.4, 1.4], color: '#fff3c4' },
    { from: [-0.7, 11, -4.6], size: [1.4, 1.4, 1.4], color: '#fff3c4' },
    { from: [3.2, 11, -0.7], size: [1.4, 1.4, 1.4], color: '#fff3c4' },
    { from: [-4.6, 11, -0.7], size: [1.4, 1.4, 1.4], color: '#fff3c4' }
  ],
  crown: [
    { from: [-4.4, 7.8, -4.4], size: [8.8, 2, 8.8], color: '#ffc23d', top: '#e0a526' },
    { from: [-4.4, 9.8, 3.4], size: [1.2, 2, 1], color: '#ffd76a' },
    { from: [-0.6, 9.8, 3.4], size: [1.2, 2.6, 1], color: '#ffd76a' },
    { from: [3.2, 9.8, 3.4], size: [1.2, 2, 1], color: '#ffd76a' },
    { from: [-4.4, 9.8, -4.4], size: [1.2, 2, 1], color: '#ffd76a' },
    { from: [-0.6, 9.8, -4.4], size: [1.2, 2.6, 1], color: '#ffd76a' },
    { from: [3.2, 9.8, -4.4], size: [1.2, 2, 1], color: '#ffd76a' },
    { from: [-0.6, 8.3, 4.3], size: [1.2, 1.2, 0.5], color: '#e0303c' },
    { from: [-3, 8.5, 4.3], size: [0.9, 0.9, 0.5], color: '#4da3ff' },
    { from: [2.1, 8.5, 4.3], size: [0.9, 0.9, 0.5], color: '#4da3ff' }
  ]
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
  for (const [name, make] of Object.entries(CAPES)) files[`capes/${name}.png`] = make(imgs)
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
