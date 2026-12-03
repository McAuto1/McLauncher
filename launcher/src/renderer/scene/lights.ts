import { rng, svg } from '../util'

// Classic C9 bulbs on a drooping wire across the top of the view. Smooth vector, with glow and a slow chase.
const COLORS = [
  { core: '#ff4f4a', glow: '#ff3b30' },
  { core: '#ffc94a', glow: '#ffb020' },
  { core: '#3fdc7c', glow: '#22c55e' },
  { core: '#5aa9ff', glow: '#3b82f6' },
  { core: '#ff9a3d', glow: '#ff7a1a' }
]

export function buildLights(host: HTMLElement): () => void {
  const root = svg('svg', { class: 'lights', 'aria-hidden': 'true' })
  host.appendChild(root)

  const draw = () => {
    const w = host.clientWidth
    const h = 96
    root.setAttribute('viewBox', `0 0 ${w} ${h}`)
    root.setAttribute('width', String(w))
    root.setAttribute('height', String(h))
    root.innerHTML = ''
    const defs = svg('defs', {}, root)
    COLORS.forEach((c, i) => {
      const g = svg('radialGradient', { id: `bulb${i}`, cx: '35%', cy: '30%', r: '75%' }, defs)
      svg('stop', { offset: 0, 'stop-color': '#ffffff' }, g)
      svg('stop', { offset: 0.25, 'stop-color': c.core }, g)
      svg('stop', { offset: 1, 'stop-color': c.glow, 'stop-opacity': 0.85 }, g)
      const halo = svg('radialGradient', { id: `halo${i}` }, defs)
      svg('stop', { offset: 0, 'stop-color': c.glow, 'stop-opacity': 0.55 }, halo)
      svg('stop', { offset: 1, 'stop-color': c.glow, 'stop-opacity': 0 }, halo)
    })

    const r = rng(7)
    const span = Math.max(180, Math.min(260, w / 5))
    const hooks: number[] = []
    for (let x = -span * 0.3; x < w + span; x += span) hooks.push(x)
    // Each scallop is a quadratic from hook to hook. Bulbs sit exactly on it, their sockets turned along it.
    let wire = ''
    let hookMarks = ''
    const bulbs: { x: number; y: number; tilt: number }[] = []
    for (let i = 0; i < hooks.length - 1; i++) {
      const x1 = hooks[i]
      const x2 = hooks[i + 1]
      const y1 = 5
      const sag = 26 + r() * 10
      const mx = (x1 + x2) / 2
      const cy = y1 + sag * 2
      wire += `M${x1.toFixed(1)} ${y1} Q${mx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y1} `
      hookMarks += `<path d="M${(x1 - 3).toFixed(1)} -2 v6 a3 3 0 0 0 6 0" stroke="#3a4a5e" stroke-width="1.6" fill="none"/>`
      const count = Math.round((x2 - x1) / 46)
      for (let k = 1; k < count; k++) {
        const t = k / count
        const x = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * mx + t * t * x2
        const y = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y1
        const dx = 2 * (1 - t) * (mx - x1) + 2 * t * (x2 - mx)
        const dy = 2 * (1 - t) * (cy - y1) + 2 * t * (y1 - cy)
        // Hang straight down, leaning a little with the wire.
        const tilt = (Math.atan2(dy, dx) * 180) / Math.PI * 0.3 + (r() * 6 - 3)
        bulbs.push({ x, y, tilt })
      }
    }
    // Twisted pair: two strands crossing, with a faint highlight so the wire reads against the night.
    root.insertAdjacentHTML('beforeend', `<path d="${wire}" stroke="#0d2418" stroke-width="3.4" fill="none"/>
      <path d="${wire}" stroke="#1f4a31" stroke-width="1.6" fill="none" stroke-dasharray="5 4"/>
      <path d="${wire}" stroke="#5b8a6c" stroke-width="0.7" fill="none" opacity="0.5" stroke-dasharray="2 7"/>${hookMarks}`)
    // The last bulb you can see is always red (click it: it's the Driller's secret).
    const visible = bulbs.filter((b) => b.x > 0 && b.x < w - 8)
    const last = visible[visible.length - 1]
    bulbs.forEach((p, index) => {
      const isLast = p === last
      const ci = isLast ? 0 : index % COLORS.length
      const b = svg('g', { class: `bulb chase-${index % 4}${isLast ? ' bulb-last' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.tilt.toFixed(1)})` }, root)
      svg('circle', { cx: 0, cy: 17, r: 26, fill: `url(#halo${ci})`, class: 'halo' }, b)
      // Socket clipped round the wire.
      svg('path', { d: 'M-3.6 -2.5 a3.6 3.6 0 0 1 7.2 0', stroke: '#0d2418', 'stroke-width': 1.6, fill: 'none' }, b)
      svg('rect', { x: -3.6, y: -1, width: 7.2, height: 9, rx: 1.6, fill: '#1d3b24' }, b)
      svg('path', { d: 'M-3.6 2 h7.2 M-3.6 5 h7.2', stroke: '#2c5537', 'stroke-width': 0.8 }, b)
      svg('path', { d: 'M-5 8 C-8 14 -7 22 0 31 C7 22 8 14 5 8 Z', fill: `url(#bulb${ci})`, class: 'glass' }, b)
      svg('path', { d: 'M-2.5 11 C-4 15 -3.5 19 -1.2 22', stroke: '#ffffff', 'stroke-width': 1.2, opacity: 0.7, fill: 'none', 'stroke-linecap': 'round' }, b)
    })
  }
  draw()
  const ro = new ResizeObserver(draw)
  ro.observe(host)
  return () => ro.disconnect()
}
