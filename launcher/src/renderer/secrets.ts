import shoeUrl from './assets/eggs/arech-shoe.png'
import drillerUrl from './assets/eggs/arech-driller.jpg'
import faceUrl from './assets/eggs/arech-face.png'
import { t } from './i18n'
import { sfx } from './sfx'
import { $, esc, reducedMotion } from './util'

/**
 * Secrets. Arech is in on it. Each one gives a reward the first time (the server keeps track):
 *  - Arech Shoe: click the creeper logo. It fuses, blows up, and a shoe with a Santa hat is left behind.
 *    Reward: the Arech Shoe cape.
 *  - Arech Moon: click the moon. Reward: the Arech Moon cape.
 *  - Lumen Math: press the Game log tab three times in a row. Reward: the Lumen Math cape.
 *  - Arech Driller: click the last light on the string (the red one). A polaroid slides in and the snow
 *    turns into cash. Reward: the Arech Driller player card.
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

let drillerTimer = 0
export function showDriller(): void {
  document.querySelector('.polaroid')?.remove()
  const card = document.createElement('figure')
  card.className = 'polaroid'
  card.innerHTML = `<img src="${drillerUrl}" alt=""><figcaption>Arech Driller</figcaption>`
  document.body.appendChild(card)
  sfx.kaching()
  setCash(true)
  clearTimeout(drillerTimer)
  drillerTimer = window.setTimeout(() => {
    card.classList.add('leaving')
    setTimeout(() => card.remove(), 500)
    setCash(false)
  }, 9000)
  card.onclick = () => {
    clearTimeout(drillerTimer)
    card.classList.add('leaving')
    setTimeout(() => card.remove(), 500)
    setCash(false)
  }
}

// ---------- Arech Moon ----------

let moonTimer = 0
export function showMoon(): void {
  const moon = document.querySelector<HTMLElement>('.moon')
  if (!moon) return
  moon.style.setProperty('--face', `url("${faceUrl}")`)
  moon.classList.add('arech')
  sfx.reveal(2)
  clearTimeout(moonTimer)
  moonTimer = window.setTimeout(() => moon.classList.remove('arech'), 12000)
}

// ---------- Lumen Math ----------

export function showLumen(): void {
  document.querySelector('.lumen')?.remove()
  const el = document.createElement('div')
  el.className = 'lumen'
  el.innerHTML = `<p class="lumen-eq">e<sup>iπ</sup> + 1 = 0</p><p class="lumen-by">${esc('Lumen Math')}</p>`
  $('view').appendChild(el)
  sfx.success()
  setTimeout(() => el.classList.add('leaving'), 7000)
  setTimeout(() => el.remove(), 7800)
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
    showLumen()
    found('lumen')
  }
}

export function initSecrets(opts: {
  toast: (text: string) => void
  setCash: (on: boolean) => void
  claim: (id: string) => Promise<{ item: string; fresh: boolean } | null>
  itemName: (id: string) => string
}): void {
  toast = opts.toast
  setCash = (on) => opts.setCash(on && !reducedMotion())
  claim = opts.claim
  itemName = opts.itemName
  renderSecretCount()

  // The moon and the last light sit behind the home page, so check where the click landed.
  document.addEventListener('pointerdown', (e) => {
    if ($('view').dataset.page !== 'home') return
    if ((e.target as Element).closest('button, .glass, .hero-copy, .skin-canvas, .friend')) return
    if (inside(document.querySelector('.moon'), e.clientX, e.clientY)) {
      if (document.querySelector('.moon.arech')) return
      showMoon()
      found('moon')
    } else if (inside(document.querySelector('.bulb-last'), e.clientX, e.clientY)) {
      showDriller()
      found('driller')
    }
  })
}
