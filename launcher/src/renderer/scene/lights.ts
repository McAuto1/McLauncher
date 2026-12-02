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
    let wire = ''
    let index = 0
    for (let i = 0; i < hooks.length - 1; i++) {
      const x1 = hooks[i]
      const x2 = hooks[i + 1]
      const y1 = 6
      const sag = 30 + r() * 10
      const mx = (x1 + x2) / 2
      wire += `M${x1} ${y1} Q${mx} ${y1 + sag * 2} ${x2} ${y1} `
      const count = Math.round((x2 - x1) / 46)
      for (let k = 1; k < count; k++) {
        const t = k / count
        const x = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * mx + t * t * x2
        const y = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * (y1 + sag * 2) + t * t * y1
        const slope = 2 * (1 - t) * (mx - x1) + 2 * t * (x2 - mx)
        const dy = 2 * (1 - t) * (sag * 2) - 2 * t * (sag * 2)
        const tilt = (Math.atan2(dy, slope) * 180) / Math.PI * 0.35 + (r() * 10 - 5)
        const ci = index++ % COLORS.length
        const b = svg('g', { class: `bulb chase-${index % 4}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(1)})` }, root)
        svg('circle', { cx: 0, cy: 15, r: 26, fill: `url(#halo${ci})`, class: 'halo' }, b)
        svg('rect', { x: -3.5, y: -1, width: 7, height: 8, rx: 1.5, fill: '#1d3b24' }, b)
        svg('path', { d: 'M-5 7 C-8 13 -7 21 0 30 C7 21 8 13 5 7 Z', fill: `url(#bulb${ci})`, class: 'glass' }, b)
        svg('path', { d: 'M-2.5 10 C-4 14 -3.5 18 -1.2 21', stroke: '#ffffff', 'stroke-width': 1.2, opacity: 0.7, fill: 'none', 'stroke-linecap': 'round' }, b)
      }
    }
    root.insertAdjacentHTML('afterbegin', `<path d="${wire}" stroke="#0c1d14" stroke-width="2.2" fill="none"/>`)
  }
  draw()
  const ro = new ResizeObserver(draw)
  ro.observe(host)
  return () => ro.disconnect()
}
