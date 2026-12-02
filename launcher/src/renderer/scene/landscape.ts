import { rng, svg } from '../util'

const W = 1600
const H = 900

function layer(cls: string, depth: number): SVGSVGElement {
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMax slice', class: `layer ${cls}`, 'data-depth': depth, 'aria-hidden': 'true' })
}

function gradient(root: SVGSVGElement, id: string, stops: [number, string, number?][], vertical = true): void {
  const defs = root.querySelector('defs') ?? svg('defs', {}, root)
  const g = svg('linearGradient', { id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: vertical ? 1 : 0 }, defs)
  for (const [o, c, a] of stops) svg('stop', { offset: o, 'stop-color': c, 'stop-opacity': a ?? 1 }, g)
}

/** A ridge line with snow caps on the peaks. */
function mountains(root: SVGSVGElement, seed: number, base: number, height: number, fill: string, snow: string): void {
  const r = rng(seed)
  const pts: [number, number][] = []
  let x = -40
  while (x < W + 80) {
    pts.push([x, base - height * (0.35 + r() * 0.65)])
    x += 90 + r() * 140
    pts.push([x, base - height * (0.05 + r() * 0.3)])
    x += 60 + r() * 120
  }
  const d = `M-40 ${H} ` + pts.map(([px, py]) => `L${px.toFixed(0)} ${py.toFixed(0)}`).join(' ') + ` L${W + 80} ${H} Z`
  svg('path', { d, fill }, root)
  // Snow caps: a jagged band hanging under each peak.
  for (let i = 0; i < pts.length; i += 2) {
    const [px, py] = pts[i]
    const left = pts[i - 1] ?? [px - 120, py + 160]
    const right = pts[i + 1] ?? [px + 120, py + 160]
    const k = 0.28 + r() * 0.12
    const lx = px + (left[0] - px) * k
    const ly = py + (left[1] - py) * k
    const rx = px + (right[0] - px) * k
    const ry = py + (right[1] - py) * k
    const teeth = 4
    let cap = `M${px} ${py} L${rx.toFixed(1)} ${ry.toFixed(1)}`
    for (let t = 1; t <= teeth; t++) {
      const tx = rx + (lx - rx) * (t / (teeth + 1))
      const ty = ry + (ly - ry) * (t / (teeth + 1)) + (t % 2 ? 14 + r() * 16 : -2)
      cap += ` L${tx.toFixed(1)} ${ty.toFixed(1)}`
    }
    cap += ` L${lx.toFixed(1)} ${ly.toFixed(1)} Z`
    svg('path', { d: cap, fill: snow }, root)
  }
}

/** One snowy fir silhouette. */
export function pine(x: number, y: number, h: number, r: () => number, body: string, snow: string): string {
  const tiers = 4 + Math.floor(r() * 2)
  const w = h * (0.34 + r() * 0.06)
  let d = ''
  let s = ''
  for (let i = 0; i < tiers; i++) {
    const top = y - h + (h * 0.82 * i) / tiers
    const bot = y - h * 0.1 - (h * 0.82 * (tiers - 1 - i)) / tiers * 0.72
    const half = w * (0.35 + (0.65 * (i + 1)) / tiers)
    d += `M${x} ${top} L${x + half} ${bot} Q${x} ${bot - h * 0.05} ${x - half} ${bot} Z `
    s += `M${x} ${top} L${x - half * 0.75} ${top + (bot - top) * 0.72} Q${x - half * 0.3} ${top + (bot - top) * 0.6} ${x} ${top + (bot - top) * 0.66} Z `
  }
  return `<path d="M${x - h * 0.03} ${y} h${h * 0.06} v${-h * 0.14} h${-h * 0.06}Z" fill="#1a1410"/><path d="${d}" fill="${body}"/><path d="${s}" fill="${snow}"/>`
}

function forest(root: SVGSVGElement, seed: number, baseY: number, count: number, minH: number, maxH: number, body: string, snow: string, gap = 0): void {
  const r = rng(seed)
  let html = ''
  for (let i = 0; i < count; i++) {
    const x = (i / count) * (W + 120) - 60 + r() * 40
    if (gap && Math.abs(x - W / 2) < gap) continue // keep the middle clear for the big tree
    const h = minH + r() * (maxH - minH)
    html += pine(x, baseY + r() * 18, h, r, body, snow)
  }
  root.insertAdjacentHTML('beforeend', html)
}

/** Builds the background layers into `host`. Each layer has a parallax depth. */
export function buildLandscape(host: HTMLElement): void {
  const far = layer('mountains-far', 4)
  gradient(far, 'mfar', [[0, '#22365f'], [1, '#14213f']])
  mountains(far, 3, 560, 330, 'url(#mfar)', '#c9d8f0')
  host.appendChild(far)

  const near = layer('mountains-near', 8)
  gradient(near, 'mnear', [[0, '#1a2b4f'], [1, '#0f1a33']])
  mountains(near, 11, 640, 260, 'url(#mnear)', '#dbe6f7')
  host.appendChild(near)

  // Slot for the 3D village sits between mountains and forest (see world3d.ts).
  const worldSlot = document.createElement('div')
  worldSlot.className = 'layer world-slot'
  worldSlot.dataset.depth = '11'
  host.appendChild(worldSlot)

  const forestFar = layer('forest-far', 14)
  forest(forestFar, 21, 700, 70, 70, 130, '#132a33', '#9fb6cf')
  host.appendChild(forestFar)

  const ground = layer('ground', 20)
  gradient(ground, 'snowfield', [[0, '#e9f1fc'], [0.5, '#c4d4ea'], [1, '#8ea5c6']])
  svg('path', { d: `M-40 760 C 300 700, 600 745, 800 735 S 1300 700, 1660 750 L1660 ${H} L-40 ${H} Z`, fill: 'url(#snowfield)' }, ground)
  svg('path', { d: `M-40 800 C 260 770, 520 790, 760 812 S 1260 790, 1660 805 L1660 ${H} L-40 ${H} Z`, fill: '#f4f8ff', opacity: 0.55 }, ground)
  forest(ground, 37, 770, 26, 150, 260, '#0d1f1a', '#e4edf9', 330)
  host.appendChild(ground)
}
