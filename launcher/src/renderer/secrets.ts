import shoeUrl from './assets/eggs/arech-shoe.png'
import drillerUrl from './assets/eggs/arech-driller.jpg'
import faceUrl from './assets/eggs/arech-face.png'
import { t } from './i18n'
import { sfx } from './sfx'
import { $, reducedMotion } from './util'

/**
 * Secrets. Arech is in on it. Each one gives a reward the first time (the server keeps track):
 *  - Arech Shoe: click the creeper logo. It fuses, blows up, and a shoe with a Santa hat is left behind.
 *    Reward: the Arech Shoe cape.
 *  - Arech Moon: click the moon. Reward: the Arech Moon cape.
 *  - Lumen Math: press the Game log tab three times in a row. Back on Play, a comet draws the Möbius strip
 *    round the tree star. Reward: the Lumen Math cape.
 *  - Arech Driller: click the last light on the string (the red one). A polaroid slides in and the snow
 *    turns into cash. Reward: the Arech Driller player card.
 * Each one stays until it's clicked.
 */
export const SECRETS = [
  { id: 'shoe', name: 'Arech Shoe' },
  { id: 'driller', name: 'Arech Driller' },
  { id: 'moon', name: 'Arech Moon' },
  { id: 'lumen', name: 'Lumen Math' }
] as const
type SecretId = (typeof SECRETS)[number]['id']

const KEY = 'ml.secrets'
const foundSet = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')) } catch { return new Set() }
}

let toast: (text: string) => void = () => {}
let setCash: (on: boolean) => void = () => {}
let claim: (id: string) => Promise<{ item: string; fresh: boolean } | null> = async () => null
let itemName: (id: string) => string = (id) => id
let goHome: () => void = () => {}
/** Dev tools only show a secret: no reward, not counted. */
let previewing = false
export function previewSecret(show: () => void): void {
  previewing = true
  try { show() } finally { setTimeout(() => (previewing = false), 4000) }
}

export function renderSecretCount(): void {
  const el = document.getElementById('secrets-count')
  if (el) el.textContent = t('secret.count', { n: foundSet().size, m: SECRETS.length })
}

function found(id: SecretId): void {
  if (previewing) return
  const s = foundSet()
  const first = !s.has(id)
  s.add(id)
  localStorage.setItem(KEY, JSON.stringify([...s]))
  renderSecretCount()
  const name = SECRETS.find((x) => x.id === id)!.name
  // The reward comes from the server, once per account (even if this PC forgot the secret).
  void claim(id).then((r) => {
    if (r?.fresh) toast(t('secret.reward', { name, item: itemName(r.item) }))
    else if (first) toast(t('secret.found', { name }))
  }, () => { if (first) toast(t('secret.found', { name })) })
}

// ---------- Arech Shoe ----------

/** Called by the logo when the creeper finishes fusing. Leaves the shoe until it's clicked. */
export function explodeLogo(host: HTMLElement): void {
  sfx.boom()
  host.classList.add('exploded')
  const burst = document.createElement('div')
  burst.className = 'blast'
  const colors = ['#4caf3f', '#8fdc6a', '#2f7a26', '#ffffff', '#c8323c', '#f6f3ec']
  for (let i = 0; i < 22; i++) {
    const p = document.createElement('i')
    const a = (i / 22) * Math.PI * 2 + Math.random() * 0.4
    const d = 34 + Math.random() * 40
    p.style.cssText = `--x:${(Math.cos(a) * d).toFixed(1)}px;--y:${(Math.sin(a) * d).toFixed(1)}px;--c:${colors[i % colors.length]};--s:${3 + Math.round(Math.random() * 4)}px`
    burst.appendChild(p)
  }
  host.appendChild(burst)
  setTimeout(() => burst.remove(), 900)

  const shoe = document.createElement('img')
  shoe.className = 'logo-shoe'
  shoe.src = shoeUrl
  shoe.alt = 'Arech Shoe'
  host.appendChild(shoe)
  found('shoe')
}

/** Click on the shoe: squeak, hop, and the creeper comes back. Returns true if a shoe was there. */
export function clickShoe(host: HTMLElement): boolean {
  const shoe = host.querySelector<HTMLImageElement>('.logo-shoe')
  if (!shoe) return false
  sfx.squeak()
  shoe.classList.add('hop')
  setTimeout(() => {
    shoe.remove()
    host.classList.remove('exploded')
    host.classList.add('puff')
    sfx.puff()
    setTimeout(() => host.classList.remove('puff'), 600)
  }, 420)
  return true
}

// ---------- Arech Driller ----------

/** The polaroid and the cash rain stay until the polaroid is clicked. */
export function showDriller(): void {
  document.querySelector('.polaroid')?.remove()
  const card = document.createElement('figure')
  card.className = 'polaroid'
  card.title = 'Arech Driller'
  card.innerHTML = `<img src="${drillerUrl}" alt=""><figcaption>Arech Driller</figcaption>`
  document.body.appendChild(card)
  sfx.kaching()
  setCash(true)
  card.onclick = () => {
    card.onclick = null
    card.classList.add('leaving')
    setTimeout(() => card.remove(), 500)
    setCash(false)
  }
}

// ---------- Arech Moon ----------

/** Arech's face fills the moon until the moon is clicked again. */
export function showMoon(): void {
  const moon = document.querySelector<HTMLElement>('.moon')
  if (!moon) return
  moon.style.setProperty('--face', `url("${faceUrl}")`)
  moon.classList.add('arech')
  sfx.reveal(2)
}
function hideMoon(): void {
  document.querySelector('.moon')?.classList.remove('arech')
  sfx.puff()
}

// ---------- Lumen Math ----------

/**
 * A comet loops round the tree star and its trail builds the Lumen Math logo: a twisted figure-eight band
 * (a Möbius strip) in blue, violet and pink. Once it's whole it keeps glowing until it's clicked.
 */
let lumenStop: (() => void) | null = null
export function showLumen(): void {
  lumenStop?.()
  goHome()
  requestAnimationFrame(() => drawLumen())
}

function drawLumen(): void {
  const view = $('view')
  const vr = view.getBoundingClientRect()
  const starEl = document.querySelector('.tree .star')
  const sr = starEl?.getBoundingClientRect()
  const cx = sr && sr.width ? sr.left + sr.width / 2 - vr.left : vr.width * 0.55
  const cy = sr && sr.width ? sr.top + sr.height / 2 - vr.top : vr.height * 0.2
  const W = 400
  const H = 240
  const top = Math.max(4, cy - H / 2)
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cv = document.createElement('canvas')
  cv.className = 'lumen-mobius'
  cv.width = W * dpr
  cv.height = H * dpr
  cv.style.cssText = `left:${cx - W / 2}px;top:${top}px;width:${W}px;height:${H}px`
  cv.title = 'Lumen Math'
  view.appendChild(cv)
  const g = cv.getContext('2d')!
  // The strip is drawn here first, then copied twice (blurred glow + sharp).
  const off = document.createElement('canvas')
  off.width = cv.width
  off.height = cv.height
  const o = off.getContext('2d')!
  o.scale(dpr, dpr)
  const ox = W / 2
  const oy = cy - top // the star, where the band crosses itself

  // ---- the shape: a real 3D band ----
  // Centre line: a figure-eight that dips in depth, so one side passes in front of the other at the star.
  // Across it, the band turns half a turn on the way round: a Möbius strip, like the Lumen Math logo.
  type V = [number, number, number]
  const A = 150
  const B = 70
  const C = 46
  const HALF = 17
  const centre = (t: number): V => [A * Math.sin(t), B * Math.sin(t) * Math.cos(t), C * Math.cos(t)]
  const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
  const N = 260
  const ACROSS = 3
  // Points on the band: rows along t, columns across (v from -1 to 1).
  const grid: V[][] = []
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2
    const c = centre(t)
    const tan = norm(sub(centre(t + 0.002), centre(t - 0.002)))
    const up: V = [0, 0, 1]
    const n0 = norm(sub(up, tan.map((x) => x * dot(up, tan)) as V))
    const b0 = cross(tan, n0)
    const th = t / 2 + 0.5
    const d: V = [
      Math.cos(th) * n0[0] + Math.sin(th) * b0[0],
      Math.cos(th) * n0[1] + Math.sin(th) * b0[1],
      Math.cos(th) * n0[2] + Math.sin(th) * b0[2]
    ]
    const row: V[] = []
    for (let j = 0; j <= ACROSS; j++) {
      const v = (j / ACROSS) * 2 - 1
      row.push([c[0] + d[0] * v * HALF, c[1] + d[1] * v * HALF, c[2] + d[2] * v * HALF])
    }
    grid.push(row)
  }
  const LIGHT = norm([-0.35, -0.6, 0.75])
  const hue = (t: number) => 200 + 125 * (0.5 - 0.5 * Math.cos(t)) // blue → violet → pink and back

  const BUILD = 3600 // ms for the comet to close the loop
  const LAP = 2200 // ms per lap afterwards
  const still = reducedMotion()
  const t0 = performance.now()
  let raf = 0
  let alive = true

  const frame = (now: number) => {
    if (!alive) return
    const el = now - t0
    const built = still ? 1 : Math.min(1, el / BUILD)
    // A slow sway round the vertical axis shows that it's 3D.
    const yaw = still ? 0.25 : 0.25 + 0.28 * Math.sin(el / 2600)
    const pitch = -0.32
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
    const turn = (p: V): V => {
      const x = p[0] * cyw + p[2] * syw
      const z = -p[0] * syw + p[2] * cyw
      return [x, p[1] * cp - z * sp, p[1] * sp + z * cp]
    }
    const CAM = 520
    const proj = (p: V) => { const k = CAM / (CAM - p[2]); return { x: ox + p[0] * k, y: oy + p[1] * k, z: p[2] } }

    // Every little patch of band, back to front (painter's algorithm), so crossings hide properly.
    const rows = Math.round(built * N)
    const tw = grid.slice(0, rows + 1).map((r) => r.map(turn))
    const quads: { z: number; pts: { x: number; y: number }[]; fill: string }[] = []
    for (let i = 0; i < rows; i++) {
      const t = (i / N) * Math.PI * 2
      for (let j = 0; j < ACROSS; j++) {
        const a = tw[i][j], b = tw[i + 1][j], c = tw[i + 1][j + 1], d = tw[i][j + 1]
        const n = norm(cross(sub(b, a), sub(d, a)))
        const lit = Math.abs(dot(n, LIGHT))
        const shine = Math.pow(lit, 18) * 35
        const edge = j === 0 || j === ACROSS - 1 ? -6 : 0
        const fresh = Math.max(0, 1 - (rows - i) / 18) // just laid down by the comet: brighter
        quads.push({
          z: (a[2] + b[2] + c[2] + d[2]) / 4,
          pts: [a, b, c, d].map(proj),
          fill: `hsl(${hue(t)} 90% ${Math.min(96, 24 + 46 * lit + shine + edge + fresh * 25)}%)`
        })
      }
    }
    quads.sort((p, q) => p.z - q.z)
    o.clearRect(0, 0, W, H)
    o.lineJoin = 'round'
    o.lineWidth = 0.8
    for (const q of quads) {
      o.fillStyle = q.fill
      o.strokeStyle = q.fill
      o.beginPath()
      o.moveTo(q.pts[0].x, q.pts[0].y)
      for (let k = 1; k < 4; k++) o.lineTo(q.pts[k].x, q.pts[k].y)
      o.closePath()
      o.fill()
      o.stroke()
    }

    const pulse = built < 1 ? 1 : 0.85 + 0.15 * Math.sin(el / 480)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, cv.width, cv.height)
    g.globalCompositeOperation = 'lighter'
    g.globalAlpha = 0.6 * pulse
    g.filter = `blur(${10 * dpr}px)`
    g.drawImage(off, 0, 0)
    g.filter = 'none'
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.drawImage(off, 0, 0)

    if (!still) {
      // The comet: at the end of the band while it builds, then running round it. Drawn on top, with a tail.
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const at = built < 1 ? built * Math.PI * 2 : ((el - BUILD) / LAP) * Math.PI * 2
      g.globalCompositeOperation = 'lighter'
      for (let k = 16; k >= 0; k--) {
        const p = proj(turn(centre(at - k * 0.045)))
        g.fillStyle = `rgb(255 255 255 / ${(1 - k / 17) * 0.7})`
        g.beginPath()
        g.arc(p.x, p.y, 4.5 * (1 - k / 20), 0, Math.PI * 2)
        g.fill()
      }
      const p = proj(turn(centre(at)))
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 26)
      gl.addColorStop(0, 'rgb(255 255 255 / 0.95)')
      gl.addColorStop(0.3, 'rgb(170 190 255 / 0.5)')
      gl.addColorStop(1, 'rgb(120 120 255 / 0)')
      g.fillStyle = gl
      g.fillRect(p.x - 26, p.y - 26, 52, 52)
      g.globalCompositeOperation = 'source-over'
      raf = requestAnimationFrame(frame)
    }
  }
  raf = requestAnimationFrame(frame)

  const stop = () => {
    if (!alive) return
    alive = false
    cancelAnimationFrame(raf)
    cv.classList.add('leaving')
    setTimeout(() => cv.remove(), 700)
    if (lumenStop === stop) lumenStop = null
  }
  lumenStop = stop
  cv.onclick = () => {
    sfx.puff()
    stop()
  }
}

// ---------- wiring ----------

const inside = (el: Element | null, x: number, y: number) => {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}

/** The Game log tab was pressed. Three presses in a row (nothing else in between) is Lumen Math. */
let logPresses: number[] = []
export function tabPressed(page: string): void {
  const now = Date.now()
  if (page !== 'log') {
    logPresses = []
    return
  }
  logPresses = [...logPresses.filter((x) => now - x < 4000), now]
  if (logPresses.length >= 3) {
    logPresses = []
    sfx.success()
    showLumen()
    found('lumen')
  }
}

export function initSecrets(opts: {
  toast: (text: string) => void
  setCash: (on: boolean) => void
  claim: (id: string) => Promise<{ item: string; fresh: boolean } | null>
  itemName: (id: string) => string
  /** Close any open page and go back to Play. */
  goHome: () => void
}): void {
  toast = opts.toast
  setCash = (on) => opts.setCash(on && !reducedMotion())
  claim = opts.claim
  itemName = opts.itemName
  goHome = opts.goHome
  renderSecretCount()

  // The moon and the last light sit behind the home page, so check where the click landed.
  document.addEventListener('pointerdown', (e) => {
    if ($('view').dataset.page !== 'home') return
    if ((e.target as Element).closest('button, .glass, .hero-copy, .skin-canvas, .friend')) return
    if (inside(document.querySelector('.moon'), e.clientX, e.clientY)) {
      if (document.querySelector('.moon.arech')) return hideMoon()
      showMoon()
      found('moon')
    } else if (inside(document.querySelector('.bulb-last'), e.clientX, e.clientY)) {
      showDriller()
      found('driller')
    }
  })
}
