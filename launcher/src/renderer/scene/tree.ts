import { presentMarkup, type PresentLook } from '../present'
import { esc, head, rng, svg } from '../util'

// The detailed Christmas tree in the middle of the hero (smooth vector, not pixel art).
const VW = 440
const VH = 620
const CX = VW / 2
const TOP = 70
const BASE = 500
const TIERS = 7

let friendLayer: SVGGElement | null = null
let tipEl: HTMLElement | null = null

function tierBounds(i: number) {
  const span = (BASE - TOP) / TIERS
  const top = TOP + i * span * 0.92 - (i === 0 ? 10 : 18)
  const bot = TOP + (i + 1) * span + 6
  const half = 34 + (i + 1) * 23
  return { top, bot, half }
}

/** Point inside the tree silhouette, for lights. */
function inside(r: () => number): [number, number] {
  const y = TOP + 40 + r() * (BASE - TOP - 70)
  const k = (y - TOP) / (BASE - TOP)
  const half = 20 + k * 165
  return [CX + (r() * 2 - 1) * half * 0.86, y]
}

/** Where tier i's right edge is at height y (its outline is a cubic from the top to the right tip). */
function edgeHalf(i: number, y: number): number {
  const { top, bot, half } = tierBounds(i)
  const p = [[CX, top], [CX + half * 0.3, top + (bot - top) * 0.35], [CX + half * 0.75, bot - 22], [CX + half, bot]]
  let best = 0
  let bestD = Infinity
  for (let t = 0; t <= 1; t += 0.01) {
    const u = 1 - t
    const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    const py = w.reduce((s, k, j) => s + k * p[j][1], 0)
    if (Math.abs(py - y) < bestD) {
      bestD = Math.abs(py - y)
      best = w.reduce((s, k, j) => s + k * p[j][0], 0) - CX
    }
  }
  return best
}

/** Friend ornament spots (setFriendOrnaments) stay free of other baubles. */
const FRIEND_SLOTS: [number, number][] = [[150, 300], [292, 268], [196, 392], [262, 430], [120, 450], [330, 400], [230, 210], [176, 238], [310, 470], [100, 380]]

export function buildTree(host: HTMLElement): void {
  const r = rng(2026)
  const root = svg('svg', { viewBox: `0 0 ${VW} ${VH}`, class: 'tree', 'aria-hidden': 'true' })
  const defs = svg('defs', {}, root)

  const lin = (id: string, stops: [number, string][], x2 = 1, y2 = 0) => {
    const g = svg('linearGradient', { id, x1: 0, y1: 0, x2, y2 }, defs)
    for (const [o, c] of stops) svg('stop', { offset: o, 'stop-color': c }, g)
  }
  const rad = (id: string, stops: [number, string, number][]) => {
    const g = svg('radialGradient', { id }, defs)
    for (const [o, c, a] of stops) svg('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, g)
  }
  lin('needles', [[0, '#2f8a55'], [0.45, '#1d6a3e'], [1, '#0c3a22']])
  lin('trunk', [[0, '#6b4528'], [1, '#3a2312']])
  lin('starfill', [[0, '#fff2b8'], [1, '#ffb52e']], 0, 1)
  lin('ribbon-gold', [[0, '#ffe08a'], [1, '#c99428']])
  rad('glow', [[0, '#fff', 0.9], [0.25, '#ffd27a', 0.55], [1, '#ffb347', 0]])
  rad('bauble-shine', [[0, '#ffffff', 0.85], [1, '#ffffff', 0]])
  const blur = svg('filter', { id: 'soft', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs)
  svg('feGaussianBlur', { stdDeviation: 6 }, blur)

  // Warm halo behind the whole tree.
  svg('ellipse', { cx: CX, cy: 300, rx: 210, ry: 260, fill: 'url(#glow)', opacity: 0.22, class: 'tree-halo' }, root)

  // Trunk and skirt.
  // Trunk, standing in a drift of snow (no skirt: it read as a stray red box behind the presents).
  svg('rect', { x: CX - 16, y: BASE - 20, width: 32, height: 52, rx: 3, fill: 'url(#trunk)' }, root)
  lin('drift', [[0, '#f4f8ff'], [1, '#b9cbe4']], 0, 1)
  svg('path', { d: `M${CX - 175} ${BASE + 60} Q${CX - 120} ${BASE + 22} ${CX - 40} ${BASE + 28} Q${CX} ${BASE + 18} ${CX + 50} ${BASE + 27} Q${CX + 130} ${BASE + 20} ${CX + 180} ${BASE + 60} Z`, fill: 'url(#drift)' }, root)

  // Tiers, from bottom to top so upper tiers overlap the lower ones.
  const tiers = svg('g', { class: 'tiers' }, root)
  /** Branch tips along each tier's hem: baubles hang from these. */
  const tipsAt: [number, number, number][] = []
  for (let i = TIERS - 1; i >= 0; i--) {
    const { top, bot, half } = tierBounds(i)
    const tips = 7 + i
    let d = `M${CX} ${top} `
    // Right slope down to the right tip, then jagged hem back to the left tip.
    d += `C${CX + half * 0.3} ${top + (bot - top) * 0.35}, ${CX + half * 0.75} ${bot - 22}, ${CX + half} ${bot} `
    for (let t = 1; t <= tips; t++) {
      const x = CX + half - (2 * half * t) / tips
      const dip = bot - 12 - r() * 10
      const midX = x + half / tips
      const ty = bot + 4 + r() * 8
      d += `Q${midX} ${dip} ${x} ${ty} `
      if (t < tips) tipsAt.push([x, ty, i])
    }
    d += `C${CX - half * 0.75} ${bot - 22}, ${CX - half * 0.3} ${top + (bot - top) * 0.35}, ${CX} ${top} Z`
    svg('path', { d, fill: 'url(#needles)' }, tiers)
    // Shadow under the hem gives each tier depth.
    svg('path', { d: `M${CX - half * 0.9} ${bot - 4} Q${CX} ${bot + 10} ${CX + half * 0.9} ${bot - 4}`, stroke: '#06210f', 'stroke-width': 6, fill: 'none', opacity: 0.45 }, tiers)
    // Needle strokes for texture.
    let needles = ''
    for (let n = 0; n < 26 + i * 6; n++) {
      const y = top + 18 + r() * (bot - top - 22)
      const k = (y - top) / (bot - top)
      const x = CX + (r() * 2 - 1) * half * k * 0.92
      const len = 7 + r() * 9
      const dir = x < CX ? -1 : 1
      needles += `M${x.toFixed(1)} ${y.toFixed(1)} l${(dir * len * 0.8).toFixed(1)} ${(len * 0.55).toFixed(1)} `
    }
    svg('path', { d: needles, stroke: '#3fa46a', 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0.55, fill: 'none' }, tiers)
    // Snow lying along the upper-left slope: follows the tier's own curve, thick at the top, thin lower down.
    const slope = (t: number): [number, number] => {
      const p = [[CX, top], [CX - half * 0.3, top + (bot - top) * 0.35], [CX - half * 0.75, bot - 22], [CX - half, bot]]
      const u = 1 - t
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
      return [w.reduce((s, k, j) => s + k * p[j][0], 0), w.reduce((s, k, j) => s + k * p[j][1], 0)]
    }
    const outer: string[] = []
    const inner: string[] = []
    const end = 0.5 + r() * 0.15
    for (let t = 0; t <= end + 0.001; t += end / 10) {
      const [x, y] = slope(t)
      const thick = 9 * (1 - t / end) + 1.5 + Math.sin(t * 40 + i) * 1.2
      outer.push(`${(x + 1.5).toFixed(1)} ${(y + 1).toFixed(1)}`)
      inner.unshift(`${(x + thick * 0.8).toFixed(1)} ${(y + thick).toFixed(1)}`)
    }
    svg('path', { d: `M${outer.join(' L')} L${inner.join(' L')} Z`, fill: '#eef5ff', opacity: 0.9, 'stroke-linejoin': 'round', stroke: '#eef5ff', 'stroke-width': 2 }, tiers)
    svg('path', { d: `M${outer.slice(0, 6).join(' L')}`, stroke: '#ffffff', 'stroke-width': 1.4, fill: 'none', opacity: 0.9 }, tiers)
  }

  // Gold bead garlands: each one starts and ends at the tree's edge (where it wraps round the back),
  // sagging between, going down the tree like a loose spiral.
  const garland = svg('g', { class: 'garland' }, root)
  const garlandTiers = [1, 2, 3, 5, 6]
  garlandTiers.forEach((ti, n) => {
    const { top, bot } = tierBounds(ti)
    const ya = top + (bot - top) * 0.5
    const yb = top + (bot - top) * 0.82
    const flip = n % 2 === 1
    const [yl, yr] = flip ? [yb, ya] : [ya, yb]
    const x1 = CX - edgeHalf(ti, yl) * 0.97
    const x2 = CX + edgeHalf(ti, yr) * 0.97
    const cy = Math.max(yl, yr) + 16
    const path = `M${x1.toFixed(1)} ${yl.toFixed(1)} Q${CX} ${cy.toFixed(1)} ${x2.toFixed(1)} ${yr.toFixed(1)}`
    svg('path', { d: path, stroke: 'url(#ribbon-gold)', 'stroke-width': 2, fill: 'none', opacity: 0.85 }, garland)
    for (let t = 0.02; t <= 0.98; t += 0.045) {
      const bx = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * CX + t * t * x2
      const by = (1 - t) ** 2 * yl + 2 * (1 - t) * t * cy + t * t * yr
      // Beads near the edge are a little smaller and darker: they're turning round the tree.
      const edge = Math.min(t, 1 - t)
      svg('circle', { cx: bx.toFixed(1), cy: by.toFixed(1), r: edge < 0.08 ? 2 : 2.6, fill: edge < 0.08 ? '#c99a3a' : '#ffd76a' }, garland)
    }
  })

  // Classic baubles hanging from branch tips, never on top of each other or of a friend's ornament.
  const baubles = svg('g', { class: 'baubles' }, root)
  const colors = ['#d0363f', '#e0a526', '#3b82d6', '#c8d2e0', '#9b3fd0', '#2f9e63']
  const taken: [number, number][] = [...FRIEND_SLOTS]
  const free = (x: number, y: number, gap: number) => taken.every(([tx, ty]) => Math.hypot(tx - x, ty - y) >= gap)
  const order = tipsAt.filter(([, , ti]) => ti > 0).sort(() => r() - 0.5)
  let placed = 0
  for (const [tx, ty] of order) {
    if (placed >= 18) break
    const rr = 6 + r() * 3.5
    const hang = 6 + r() * 6
    const x = tx
    const y = ty + hang + rr
    if (!free(x, y, 30)) continue
    taken.push([x, y])
    const c = colors[placed++ % colors.length]
    svg('path', { d: `M${tx.toFixed(1)} ${(ty - 2).toFixed(1)} L${x.toFixed(1)} ${(y - rr - 2).toFixed(1)}`, stroke: '#d8c690', 'stroke-width': 0.9, opacity: 0.8 }, baubles)
    svg('rect', { x: x - 2, y: y - rr - 3, width: 4, height: 3, rx: 0.6, fill: '#c9b27a' }, baubles)
    svg('circle', { cx: x, cy: y, r: rr, fill: c }, baubles)
    svg('path', { d: `M${(x - rr).toFixed(1)} ${y.toFixed(1)} a${rr.toFixed(1)} ${(rr * 0.35).toFixed(1)} 0 0 0 ${(rr * 2).toFixed(1)} 0`, stroke: '#ffffff', 'stroke-width': 0.8, fill: 'none', opacity: 0.25 }, baubles)
    svg('circle', { cx: x - rr * 0.35, cy: y - rr * 0.35, r: rr * 0.45, fill: 'url(#bauble-shine)' }, baubles)
  }

  // Twinkling lights, each with its own glow.
  const lights = svg('g', { class: 'tree-lights' }, root)
  const warm = ['#ffd27a', '#ff7a6b', '#ffe9b0', '#8fd0ff', '#ffb347', '#a8ff9e']
  for (let i = 0; i < 56; i++) {
    const [x, y] = inside(r)
    if (!free(x, y, 11)) continue
    const c = warm[i % warm.length]
    const g = svg('g', { class: 'tl', style: `--d:${(r() * 4).toFixed(2)}s;--t:${(2.2 + r() * 2.6).toFixed(2)}s` }, lights)
    svg('circle', { cx: x, cy: y, r: 9, fill: c, opacity: 0.35, filter: 'url(#soft)' }, g)
    svg('circle', { cx: x, cy: y, r: 2.6, fill: c }, g)
    svg('circle', { cx: x - 0.8, cy: y - 0.8, r: 1, fill: '#fff' }, g)
  }

  // Friend ornaments are filled in by setFriendOrnaments().
  friendLayer = svg('g', { class: 'friend-ornaments' }, root)

  // Star with slowly turning rays.
  const star = svg('g', { class: 'star', transform: `translate(${CX} ${TOP - 18})` }, root)
  svg('circle', { r: 46, fill: 'url(#glow)', opacity: 0.8 }, star)
  const rays = svg('g', { class: 'rays' }, star)
  for (let i = 0; i < 12; i++) {
    svg('path', { d: 'M0 -6 L2 -58 L-2 -58 Z', fill: '#ffe7a3', opacity: 0.35, transform: `rotate(${i * 30})` }, rays)
  }
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2
    const rr = i % 2 ? 11 : 26
    pts.push(`${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`)
  }
  svg('polygon', { points: pts.join(' '), fill: 'url(#starfill)', stroke: '#fff3c4', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, star)

  // Presents (same drawing as the advent calendar's).
  const gifts = svg('g', { class: 'gifts' }, root)
  const giftDefs: [number, number, PresentLook][] = [
    // x, width, look. Back row first so the front row overlaps it.
    [142, 64, { a: '#3a9a62', b: '#1f5a38', ribbon: '#f4f7fb', wrap: 'stripes' }],
    [232, 74, { a: '#5b8ff0', b: '#2a50a3', ribbon: '#f2cf6b', wrap: 'stars' }],
    [64, 84, { a: '#e0505a', b: '#8e1f29', ribbon: '#f2cf6b', wrap: 'dots' }],
    [300, 86, { a: '#f0c35a', b: '#b07f18', ribbon: '#c8323c', wrap: 'flakes' }],
    [184, 58, { a: '#f6f2ea', b: '#c9c0ad', ribbon: '#c8323c', wrap: 'dots' }]
  ]
  for (const [x, w, look] of giftDefs) {
    const k = w / 82
    const g = svg('g', { transform: `translate(${(x - 8 * k).toFixed(1)} ${(BASE + 66 - 90 * k).toFixed(1)}) scale(${k.toFixed(3)})` }, gifts)
    g.innerHTML = presentMarkup(look)
  }

  host.appendChild(root)

  tipEl = document.createElement('div')
  tipEl.className = 'ornament-tip'
  tipEl.hidden = true
  host.appendChild(tipEl)
}

/** Hang a glass bauble with each online friend's head on the tree. */
export function setFriendOrnaments(names: string[]): void {
  if (!friendLayer) return
  friendLayer.innerHTML = ''
  const slots = FRIEND_SLOTS
  names.slice(0, slots.length).forEach((name, i) => {
    const [x, y] = slots[i]
    const g = svg('g', { class: 'friend', transform: `translate(${x} ${y})`, tabindex: 0, role: 'img', 'aria-label': name }, friendLayer!)
    const swing = svg('g', { class: 'swing', style: `--d:${(i * 0.37).toFixed(2)}s` }, g)
    svg('line', { x1: 0, y1: -24, x2: 0, y2: -14, stroke: '#e8d7a0', 'stroke-width': 1.2 }, swing)
    svg('rect', { x: -4, y: -16, width: 8, height: 5, rx: 1, fill: '#d9c07a' }, swing)
    const clip = svg('clipPath', { id: `fo-${i}` }, swing)
    svg('circle', { r: 13 }, clip)
    svg('circle', { r: 15.5, fill: '#ffd76a' }, swing)
    svg('image', { href: head(name, 32), x: -13, y: -13, width: 26, height: 26, 'clip-path': `url(#fo-${i})`, style: 'image-rendering: pixelated' }, swing)
    svg('circle', { r: 13, fill: 'none', stroke: '#fff7d6', 'stroke-width': 1, opacity: 0.6 }, swing)
    svg('ellipse', { cx: -5, cy: -6, rx: 4, ry: 2.5, fill: '#ffffff', opacity: 0.45 }, swing)
    const show = () => {
      if (!tipEl) return
      const box = g.getBoundingClientRect()
      const host = tipEl.parentElement!.getBoundingClientRect()
      tipEl.innerHTML = esc(name)
      tipEl.style.left = `${box.left - host.left + box.width / 2}px`
      tipEl.style.top = `${box.top - host.top - 8}px`
      tipEl.hidden = false
    }
    g.addEventListener('pointerenter', show)
    g.addEventListener('focus', show)
    g.addEventListener('pointerleave', () => tipEl && (tipEl.hidden = true))
    g.addEventListener('blur', () => tipEl && (tipEl.hidden = true))
  })
}
