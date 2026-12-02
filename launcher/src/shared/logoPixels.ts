// The McLauncher logo: our own pixel creeper face wearing a Santa hat with "ML" on the fur band.
// Shared by the app (logo.ts, as SVG) and scripts/make-icon.mts (the .exe icon).
// Grid is 32 x 32 units. The creeper face is 8 x 8 "Minecraft pixels", 3 units each.

export type Px = { x: number; y: number; w: number; h: number; c: string; part: 'face' | 'eye' | 'mouth' | 'hat' | 'band' | 'letter' | 'pom' }

export const LOGO_SIZE = 32
export const FACE = { x: 4, y: 8, cell: 3 }

/** Creeper face pattern: 0 skin, 1 eye, 2 mouth. */
const FACE_MAP = [
  '00000000',
  '00000000',
  '01100110',
  '01100110',
  '00022000',
  '00222200',
  '00222200',
  '00200200'
]

const GREENS = ['#4caf3f', '#5bbf4a', '#3f9c35', '#6ccf58', '#479f3b', '#56b846']
const DARKS = ['#0f230e', '#162f14', '#122a11']

// Small deterministic random so the logo always looks the same.
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/** Hat rows: [y, fromX, toX] in grid units. Tip flops to the right. */
const HAT_ROWS: [number, number, number][] = [
  [0, 16, 24],
  [1, 13, 27],
  [2, 11, 28],
  [3, 9, 29],
  [4, 7, 29],
  [5, 5, 28]
]
const HAT_SHADE: [number, number, number][] = [
  [0, 22, 24],
  [1, 24, 27],
  [2, 25, 28],
  [3, 26, 29],
  [4, 26, 29],
  [5, 24, 28]
]

const M = ['10001', '11011', '10101', '10001', '10001']
const L = ['100', '100', '100', '100', '111']

export function logoPixels(): Px[] {
  const r = rng(26)
  const out: Px[] = []
  const { x: fx, y: fy, cell } = FACE

  FACE_MAP.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      const part = ch === '1' ? 'eye' : ch === '2' ? 'mouth' : 'face'
      const pal = ch === '0' ? GREENS : DARKS
      out.push({ x: fx + i * cell, y: fy + j * cell, w: cell, h: cell, c: pal[Math.floor(r() * pal.length)], part })
    })
  )

  // Hat cone (red with darker right side), then fur band, letters, and pom-pom.
  for (const [y, a, b] of HAT_ROWS) out.push({ x: a, y, w: b - a + 1, h: 1, c: '#d0363f', part: 'hat' })
  for (const [y, a, b] of HAT_SHADE) out.push({ x: a, y, w: b - a + 1, h: 1, c: '#a52430', part: 'hat' })
  out.push({ x: 16, y: 1, w: 4, h: 1, c: '#e65059', part: 'hat' })
  out.push({ x: 12, y: 3, w: 5, h: 1, c: '#e65059', part: 'hat' })
  out.push({ x: 9, y: 4, w: 3, h: 1, c: '#e65059', part: 'hat' })

  out.push({ x: 2, y: 6, w: 28, h: 7, c: '#f3f1ea', part: 'band' })
  out.push({ x: 2, y: 12, w: 28, h: 1, c: '#d6d3c8', part: 'band' })
  out.push({ x: 2, y: 6, w: 28, h: 1, c: '#ffffff', part: 'band' })
  out.push({ x: 2, y: 6, w: 1, h: 7, c: '#e2dfd4', part: 'band' })
  out.push({ x: 29, y: 6, w: 1, h: 7, c: '#e2dfd4', part: 'band' })
  for (const [bx, by] of [[4, 8], [7, 10], [24, 9], [27, 8], [5, 11], [25, 11]]) out.push({ x: bx, y: by, w: 1, h: 1, c: '#e0ddd2', part: 'band' })

  const drawGlyph = (g: string[], ox: number, oy: number) =>
    g.forEach((row, y) => [...row].forEach((b, x) => b === '1' && out.push({ x: ox + x, y: oy + y, w: 1, h: 1, c: '#b8222c', part: 'letter' })))
  drawGlyph(M, 11, 7)
  drawGlyph(L, 18, 7)

  // Pom-pom hanging off the flopped tip, right side.
  out.push({ x: 29, y: 1, w: 2, h: 2, c: '#a52430', part: 'hat' })
  out.push({ x: 27, y: 3, w: 5, h: 4, c: '#ffffff', part: 'pom' })
  out.push({ x: 28, y: 2, w: 3, h: 6, c: '#ffffff', part: 'pom' })
  out.push({ x: 28, y: 7, w: 3, h: 1, c: '#dcd9ce', part: 'pom' })
  out.push({ x: 31, y: 5, w: 1, h: 2, c: '#dcd9ce', part: 'pom' })
  return out
}
