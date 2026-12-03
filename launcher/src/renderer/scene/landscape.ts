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

const f = (n: number) => n.toFixed(1)
/** Point a fraction t of the way from a to b. */
const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/**
 * A mountain range. Each peak gets a lit face and a shadow face (moonlight comes from the upper right),
 * a few rock gullies, and a snow cap that hugs the ridge and runs down the gullies in uneven tongues.
 */
function mountains(root: SVGSVGElement, seed: number, base: number, height: number, c: { lit: string; dark: string; snow: string; snowShade: string; rock: string }): void {
  const r = rng(seed)
  // Ridge: alternating peaks and saddles, with a small bump between them so slopes aren't ruler-straight.
  const pts: [number, number][] = []
  let x = -60
  while (x < W + 120) {
    pts.push([x, base - height * (0.45 + r() * 0.55)])
    x += 110 + r() * 150
    pts.push([x, base - height * (0.08 + r() * 0.28)])
    x += 80 + r() * 130
  }
  const ridge: [number, number][] = []
  for (let i = 0; i < pts.length - 1; i++) {
    ridge.push(pts[i])
    const [a, b] = [pts[i], pts[i + 1]]
    const m = lerp(a, b, 0.4 + r() * 0.2)
    ridge.push([m[0], m[1] + (r() - 0.5) * 18])
  }
  ridge.push(pts[pts.length - 1])
  const body = `M-60 ${H} ` + ridge.map(([px, py]) => `L${f(px)} ${f(py)}`).join(' ') + ` L${W + 120} ${H} Z`
  svg('path', { d: body, fill: c.lit }, root)

  for (let i = 0; i < pts.length; i += 2) {
    const peak = pts[i]
    const left = pts[i - 1] ?? [peak[0] - 160, base]
    const right = pts[i + 1] ?? [peak[0] + 160, base]
    // Shadow face: from the peak down to a point under it, then out to the left saddle.
    const foot: [number, number] = [peak[0] - (peak[0] - left[0]) * (0.15 + r() * 0.2), base + 40]
    svg('path', { d: `M${f(peak[0])} ${f(peak[1])} L${f(left[0])} ${f(left[1])} L${f(left[0])} ${base + 60} L${f(foot[0])} ${base + 60} Z`, fill: c.dark, opacity: 0.85 }, root)
    // Gullies: thin darker strokes from near the top downwards.
    let gul = ''
    for (let g = 0; g < 3; g++) {
      const s = lerp(peak, g % 2 ? right : left, 0.12 + r() * 0.2)
      const len = 40 + r() * 70
      gul += `M${f(s[0])} ${f(s[1])} q${f((r() - 0.5) * 16)} ${f(len * 0.5)} ${f((r() - 0.5) * 24)} ${f(len)} `
    }
    svg('path', { d: gul, stroke: c.rock, 'stroke-width': 2, fill: 'none', opacity: 0.5, 'stroke-linecap': 'round' }, root)

    // Snow cap: down each ridge side, then an uneven lower edge with tongues running down the slope.
    const reach = 0.3 + r() * 0.14
    const L = lerp(peak, left, reach)
    const R = lerp(peak, right, reach * (0.8 + r() * 0.3))
    let cap = `M${f(peak[0])} ${f(peak[1] - 1)} L${f(R[0])} ${f(R[1])}`
    const steps = 6
    for (let s = 1; s < steps; s++) {
      const p = lerp(R, L, s / steps)
      const tongue = s % 2 ? 16 + r() * 26 : 2 + r() * 6
      const cx = p[0] + (r() - 0.5) * 10
      cap += ` Q${f(cx + 6)} ${f(p[1] + tongue * 0.6)} ${f(cx)} ${f(p[1] + tongue)} Q${f(cx - 6)} ${f(p[1] + tongue * 0.4)} ${f(cx - 10)} ${f(p[1] + 2)}`
    }
    cap += ` L${f(L[0])} ${f(L[1])} Z`
    svg('path', { d: cap, fill: c.snow, 'stroke-linejoin': 'round' }, root)
    // The shadow side of the snow.
    const sL = lerp(peak, left, reach * 0.95)
    svg('path', { d: `M${f(peak[0])} ${f(peak[1])} L${f(sL[0])} ${f(sL[1])} Q${f(peak[0] - 6)} ${f(peak[1] + (sL[1] - peak[1]) * 0.7)} ${f(peak[0] + 2)} ${f(peak[1] + (sL[1] - peak[1]) * 0.9)} Z`, fill: c.snowShade }, root)
  }
}

/**
 * One snowy fir. Drooping tiers, a darker right side (the moon is upper right... so the left is in shade),
 * snow lying on each tier, and a little snow mound so it stands in the snow instead of on it.
 */
export function pine(x: number, y: number, h: number, r: () => number, body: string, shade: string, snow: string): string {
  const tiers = 4 + Math.floor(r() * 2)
  const w = h * (0.34 + r() * 0.07)
  let d = ''
  let dark = ''
  let s = ''
  for (let i = 0; i < tiers; i++) {
    const top = y - h + (h * 0.8 * i) / tiers
    const bot = y - h * 0.12 - ((h * 0.8 * (tiers - 1 - i)) / tiers) * 0.7
    const half = w * (0.32 + (0.68 * (i + 1)) / tiers)
    const droop = (bot - top) * 0.18
    // Branch tier: concave sides ending in drooping tips, scalloped hem.
    d += `M${f(x)} ${f(top)} Q${f(x + half * 0.35)} ${f(top + (bot - top) * 0.6)} ${f(x + half)} ${f(bot + droop * 0.4)} `
    d += `Q${f(x + half * 0.55)} ${f(bot - droop)} ${f(x + half * 0.3)} ${f(bot + droop * 0.2)} Q${f(x)} ${f(bot - droop * 1.2)} ${f(x - half * 0.3)} ${f(bot + droop * 0.2)} `
    d += `Q${f(x - half * 0.55)} ${f(bot - droop)} ${f(x - half)} ${f(bot + droop * 0.4)} Q${f(x - half * 0.35)} ${f(top + (bot - top) * 0.6)} ${f(x)} ${f(top)} Z `
    // Shade: the left half of the tier.
    dark += `M${f(x)} ${f(top)} Q${f(x - half * 0.35)} ${f(top + (bot - top) * 0.6)} ${f(x - half)} ${f(bot + droop * 0.4)} Q${f(x - half * 0.55)} ${f(bot - droop)} ${f(x - half * 0.3)} ${f(bot + droop * 0.2)} Q${f(x - half * 0.1)} ${f(bot - droop)} ${f(x)} ${f(bot - droop * 1.1)} Z `
    // Snow on the tier: a cap from the top down the right slope, lumpy underneath.
    const sb = top + (bot - top) * (0.55 + r() * 0.15)
    s += `M${f(x)} ${f(top - 1)} Q${f(x + half * 0.3)} ${f(top + (sb - top) * 0.55)} ${f(x + half * 0.78)} ${f(sb)} `
    s += `Q${f(x + half * 0.45)} ${f(sb - (sb - top) * 0.08)} ${f(x + half * 0.3)} ${f(sb - (sb - top) * 0.18)} Q${f(x)} ${f(sb - (sb - top) * 0.05)} ${f(x - half * 0.35)} ${f(sb - (sb - top) * 0.25)} `
    s += `Q${f(x - half * 0.2)} ${f(top + (sb - top) * 0.4)} ${f(x)} ${f(top - 1)} Z `
  }
  const trunkH = h * 0.16
  return `<path d="M${f(x - h * 0.028)} ${f(y + 2)} l${f(h * 0.01)} ${f(-trunkH)} h${f(h * 0.036)} l${f(h * 0.01)} ${f(trunkH)} Z" fill="#20160f"/>`
    + `<path d="${d}" fill="${body}"/><path d="${dark}" fill="${shade}"/><path d="${s}" fill="${snow}"/>`
    + `<ellipse cx="${f(x)}" cy="${f(y + 2)}" rx="${f(w * 0.42)}" ry="${f(h * 0.03 + 2)}" fill="${snow}" opacity="0.9"/>`
}

/** A row of firs standing on their own snow bank (so no tree floats over the layer behind). */
function forest(root: SVGSVGElement, seed: number, baseY: number, count: number, minH: number, maxH: number,
  c: { body: string; shade: string; snow: string; bank: string }, gap = 0): void {
  const r = rng(seed)
  // The bank: an undulating snow surface just above the tree bases, down to the bottom.
  let bank = `M-60 ${H} L-60 ${baseY + 4}`
  for (let bx = -60; bx <= W + 60; bx += 80) bank += ` Q${f(bx + 40)} ${f(baseY - 4 + r() * 14)} ${f(bx + 80)} ${f(baseY + 2 + r() * 10)}`
  bank += ` L${W + 60} ${H} Z`
  const trees: string[] = []
  for (let i = 0; i < count; i++) {
    const x = (i / count) * (W + 120) - 60 + r() * 40
    const h = minH + r() * (maxH - minH)
    const y = baseY + 6 + r() * 14
    if (gap && Math.abs(x - W / 2) < gap) continue // keep the middle clear for the big tree
    trees.push(pine(x, y, h, r, c.body, c.shade, c.snow))
  }
  root.insertAdjacentHTML('beforeend', `<path d="${bank}" fill="${c.bank}"/>` + trees.join(''))
}

/** A small log cabin at the forest edge with a lit window and a thin line of smoke. */
function cabin(root: SVGSVGElement, x: number, y: number): void {
  root.insertAdjacentHTML('beforeend', `
    <g class="cabin" transform="translate(${x} ${y})">
      <path class="smoke" d="M34 -58 c-6 -12 8 -18 2 -30 c-5 -10 7 -16 3 -26" stroke="#c9d6ea" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.28"/>
      <rect x="30" y="-58" width="9" height="20" fill="#2a1d16"/>
      <path d="M-4 -30 L24 -54 L52 -30 Z" fill="#2c1f18"/>
      <rect x="0" y="-31" width="48" height="31" fill="#3d2a1f"/>
      <path d="M0 -24 h48 M0 -17 h48 M0 -10 h48 M0 -3 h48" stroke="#2a1c14" stroke-width="1.4"/>
      <rect x="9" y="-22" width="11" height="10" fill="#ffcf73"/>
      <path d="M14.5 -22 v10 M9 -17 h11" stroke="#7a4b20" stroke-width="1.2"/>
      <rect x="30" y="-21" width="10" height="21" fill="#24180f"/>
      <ellipse cx="14.5" cy="-17" rx="16" ry="12" fill="#ffb347" opacity="0.18" class="cabin-glow"/>
      <path d="M-7 -29 Q8 -46 24 -57 Q40 -46 55 -29 Q48 -33 40 -32 Q30 -40 24 -45 Q15 -38 6 -32 Q0 -33 -7 -29 Z" fill="#e8eff9"/>
      <path d="M-8 1 Q24 -6 58 1 Z" fill="#dfe8f5"/>
    </g>`)
}

/** An old wooden fence, half buried in the snow. */
function fence(root: SVGSVGElement, x: number, y: number, n: number): void {
  let posts = ''
  for (let i = 0; i < n; i++) {
    const px = x + i * 46
    const py = y + i * 7 + (i % 2) * 2
    const tilt = (i * 7) % 5 - 2
    posts += `<g transform="translate(${px} ${py}) rotate(${tilt})"><rect x="-4" y="-46" width="9" height="50" rx="1.5" fill="#4a3426"/><path d="M-4 -46 l4.5 -5 l4.5 5 Z" fill="#4a3426"/><path d="M-5 -46 q5 -7 11 0 q-5 -2 -11 0 Z" fill="#eef4fc"/></g>`
  }
  const end = x + (n - 1) * 46
  const endY = y + (n - 1) * 7
  root.insertAdjacentHTML('beforeend', `<g class="fence">
    <path d="M${x - 6} ${y - 32} L${end + 6} ${endY - 30}" stroke="#3b2a1f" stroke-width="5" stroke-linecap="round"/>
    <path d="M${x - 6} ${y - 14} L${end + 6} ${endY - 12}" stroke="#3b2a1f" stroke-width="5" stroke-linecap="round"/>
    <path d="M${x - 6} ${y - 35} L${end + 6} ${endY - 33}" stroke="#eef4fc" stroke-width="2.5" stroke-linecap="round" opacity="0.9"/>
    ${posts}
    <path d="M${x - 30} ${y + 6} Q${(x + end) / 2} ${y - 16 + (endY - y) / 2} ${end + 40} ${endY + 6} L${end + 40} ${endY + 40} L${x - 30} ${y + 40} Z" fill="#e6eef9"/>
  </g>`)
}

/** Boot prints in the snow, wandering towards the big tree. */
function footprints(root: SVGSVGElement): void {
  const r = rng(91)
  let d = ''
  for (let i = 0; i < 16; i++) {
    const t = i / 15
    const x = 260 + t * 420 + Math.sin(t * 5) * 30
    const y = 880 - t * 95
    const side = i % 2 ? 1 : -1
    const s = 1 - t * 0.55
    d += `<ellipse cx="${f(x + side * 9 * s)}" cy="${f(y)}" rx="${f(5 * s)}" ry="${f(8 * s)}" transform="rotate(${f(-58 + r() * 6)} ${f(x + side * 9 * s)} ${f(y)})"/>`
  }
  root.insertAdjacentHTML('beforeend', `<g class="prints" fill="#9fb3d1" opacity="0.55">${d}</g>`)
}

/** Builds the background layers into `host`. Each layer has a parallax depth. */
export function buildLandscape(host: HTMLElement): void {
  const far = layer('mountains-far', 4)
  mountains(far, 3, 560, 330, { lit: '#22365f', dark: '#182847', snow: '#c9d8f0', snowShade: '#9eb2d3', rock: '#132241' })
  host.appendChild(far)

  const near = layer('mountains-near', 8)
  mountains(near, 11, 640, 260, { lit: '#1b2c50', dark: '#121f3d', snow: '#dbe6f7', snowShade: '#a9bcdb', rock: '#0d1832' })
  host.appendChild(near)

  // Slot for the 3D village sits between mountains and forest (see world3d.ts).
  const worldSlot = document.createElement('div')
  worldSlot.className = 'layer world-slot'
  worldSlot.dataset.depth = '11'
  host.appendChild(worldSlot)

  const forestFar = layer('forest-far', 14)
  forest(forestFar, 21, 700, 64, 70, 130, { body: '#16313a', shade: '#10252d', snow: '#a7bdd6', bank: '#5f7598' })
  cabin(forestFar, 250, 712)
  host.appendChild(forestFar)

  const ground = layer('ground', 20)
  gradient(ground, 'snowfield', [[0, '#e9f1fc'], [0.5, '#c4d4ea'], [1, '#8ea5c6']])
  svg('path', { d: `M-40 760 C 300 700, 600 745, 800 735 S 1300 700, 1660 750 L1660 ${H} L-40 ${H} Z`, fill: 'url(#snowfield)' }, ground)
  svg('path', { d: `M-40 800 C 260 770, 520 790, 760 812 S 1260 790, 1660 805 L1660 ${H} L-40 ${H} Z`, fill: '#f4f8ff', opacity: 0.55 }, ground)
  forest(ground, 37, 776, 24, 150, 260, { body: '#0f241d', shade: '#0a1914', snow: '#e4edf9', bank: 'none' }, 330)
  fence(ground, 70, 838, 5)
  footprints(ground)
  host.appendChild(ground)
}
