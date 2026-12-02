import { rng, svg } from '../util'

// Ice crystals growing in from the window corners (static, drawn once).
function branch(d: string[], r: () => number, x: number, y: number, angle: number, len: number, depth: number): void {
  if (depth === 0 || len < 4) return
  const x2 = x + Math.cos(angle) * len
  const y2 = y + Math.sin(angle) * len
  d.push(`M${x.toFixed(1)} ${y.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`)
  // Side spikes along the branch, like real frost ferns.
  const spikes = Math.floor(len / 9)
  for (let i = 1; i <= spikes; i++) {
    const t = i / (spikes + 1)
    const sx = x + (x2 - x) * t
    const sy = y + (y2 - y) * t
    const sl = len * 0.22 * (1 - t * 0.6)
    for (const s of [-1, 1]) {
      const a = angle + s * (0.9 + r() * 0.3)
      d.push(`M${sx.toFixed(1)} ${sy.toFixed(1)}l${(Math.cos(a) * sl).toFixed(1)} ${(Math.sin(a) * sl).toFixed(1)}`)
    }
  }
  branch(d, r, x2, y2, angle + (r() - 0.5) * 0.9, len * 0.68, depth - 1)
  if (r() < 0.7) branch(d, r, x + (x2 - x) * 0.55, y + (y2 - y) * 0.55, angle + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.4), len * 0.55, depth - 1)
}

export function buildFrost(host: HTMLElement): void {
  const corners: [string, number, number, number][] = [
    ['tl', 0, 0, Math.PI * 0.25],
    ['tr', 260, 0, Math.PI * 0.75],
    ['bl', 0, 260, -Math.PI * 0.25],
    ['br', 260, 260, -Math.PI * 0.75]
  ]
  corners.forEach(([name, cx, cy, base], ci) => {
    const r = rng(90 + ci)
    const root = svg('svg', { viewBox: '0 0 260 260', class: `frost frost-${name}`, 'aria-hidden': 'true' })
    const defs = svg('defs', {}, root)
    const g = svg('radialGradient', { id: `fog-${name}`, cx: cx / 260, cy: cy / 260, r: 0.9 }, defs)
    svg('stop', { offset: 0, 'stop-color': '#dff0ff', 'stop-opacity': 0.35 }, g)
    svg('stop', { offset: 0.5, 'stop-color': '#dff0ff', 'stop-opacity': 0.08 }, g)
    svg('stop', { offset: 1, 'stop-color': '#dff0ff', 'stop-opacity': 0 }, g)
    svg('rect', { width: 260, height: 260, fill: `url(#fog-${name})` }, root)
    const d: string[] = []
    for (let i = 0; i < 6; i++) branch(d, r, cx, cy, base + (r() - 0.5) * 1.3, 50 + r() * 60, 4)
    svg('path', { d: d.join(''), stroke: '#e8f4ff', 'stroke-width': 0.9, 'stroke-linecap': 'round', opacity: 0.45, fill: 'none' }, root)
    host.appendChild(root)
  })
}
