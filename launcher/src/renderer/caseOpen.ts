import type { CatalogItem, Rarity } from '../shared/config'
import { caseById, cos, itemById, L, rarityIndex, rarityOf, tileHtml } from './cosmetics'
import { t } from './i18n'
import { caseLook, presentSvg } from './present'
import { sfx } from './sfx'
import { esc, reducedMotion } from './util'

const TILE = 132
const GAP = 10
const PITCH = TILE + GAP
const COUNT = 58
const WIN_AT = 50

/** A random item the case could drop, using the case's odds (for filler tiles). */
export function rollLocal(caseId: string): CatalogItem | undefined {
  const c = caseById(caseId)
  const items = cos.catalog?.items.filter((i) => i.enabled !== false && !i.secret) ?? []
  if (!c || !items.length) return undefined
  const odds = Object.entries(c.odds).filter(([r, w]) => w > 0 && items.some((i) => i.rarity === r)) as Array<[Rarity, number]>
  let x = Math.random() * odds.reduce((s, [, w]) => s + w, 0)
  let pick = odds[0][0]
  for (const [r, w] of odds) {
    if ((x -= w) <= 0) { pick = r; break }
  }
  const pool = items.filter((i) => i.rarity === pick)
  return pool[Math.floor(Math.random() * pool.length)]
}

export interface CaseRun {
  caseId: string
  item: string
  duplicate: boolean
  preview?: boolean
  canEquip?: boolean
  onEquip?: (it: CatalogItem) => void
}

/** Full-screen case opening: a strip of items spins and slows down on the one you won. */
export function playCase(run: CaseRun): Promise<void> {
  const won = itemById(run.item)
  const c = caseById(run.caseId)
  if (!won || !c) return Promise.resolve()

  const tiles: CatalogItem[] = []
  for (let i = 0; i < COUNT; i++) tiles.push(i === WIN_AT ? won : rollLocal(run.caseId) ?? won)

  const root = document.createElement('div')
  root.className = 'overlay case-overlay'
  root.style.setProperty('--case-a', c.colors[0])
  root.style.setProperty('--case-b', c.colors[1])
  root.innerHTML = `
    <div class="case-stage" role="dialog" aria-modal="true" aria-label="${esc(L(c.name))}">
      ${presentSvg(caseLook(c), { size: 92, cls: 'case-stage-gift' })}
      <p class="case-title">${esc(L(c.name))}</p>
      ${run.preview ? `<p class="case-preview">${esc(t('case.preview'))}</p>` : ''}
      <div class="strip-window">
        <div class="strip">${tiles.map((it, i) => tileHtml(it, { size: 72, cls: i === WIN_AT ? 'is-win' : '' })).join('')}</div>
        <i class="strip-marker" aria-hidden="true"></i>
      </div>
      <div class="case-result" hidden aria-live="polite"></div>
      <button class="btn-ghost case-skip">${esc(t('case.skip'))}</button>
    </div>`
  document.body.appendChild(root)

  const win = root.querySelector<HTMLElement>('.strip-window')!
  const strip = root.querySelector<HTMLElement>('.strip')!
  const result = root.querySelector<HTMLElement>('.case-result')!
  const skip = root.querySelector<HTMLButtonElement>('.case-skip')!

  const width = win.clientWidth
  const jitter = (Math.random() - 0.5) * TILE * 0.7
  const target = WIN_AT * PITCH + TILE / 2 - width / 2 + jitter
  const duration = reducedMotion() ? 900 : 6200
  const ease = (x: number) => 1 - Math.pow(1 - x, 4.2)

  return new Promise((resolve) => {
    let start = 0
    let lastNotch = -1
    let done = false

    const finish = () => {
      if (done) return
      done = true
      strip.style.transform = `translate3d(${-target}px,0,0)`
      reveal()
    }

    const frame = (now: number) => {
      if (done) return
      if (!start) start = now
      const k = Math.min(1, (now - start) / duration)
      const x = target * ease(k)
      strip.style.transform = `translate3d(${-x}px,0,0)`
      const notch = Math.floor((x + width / 2) / PITCH)
      if (notch !== lastNotch) {
        lastNotch = notch
        sfx.tick()
      }
      if (k < 1) requestAnimationFrame(frame)
      else finish()
    }
    requestAnimationFrame(frame)
    skip.onclick = finish

    const close = () => {
      root.classList.add('closing')
      removeEventListener('keydown', onKey)
      setTimeout(() => root.remove(), 200)
      resolve()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done ? close() : finish()
    }
    addEventListener('keydown', onKey)

    function reveal(): void {
      skip.hidden = true
      const r = rarityOf(won!.rarity)
      const ri = rarityIndex(won!.rarity)
      root.classList.add('revealed', `rarity-${won!.rarity}`)
      root.style.setProperty('--r', r?.color ?? '#fff')
      sfx.reveal(ri)
      result.hidden = false
      result.innerHTML = `
        <p class="case-rarity">${esc(L(r?.name))}</p>
        <h2 class="case-item">${esc(L(won!.name))}</h2>
        <p class="case-note">${esc(run.duplicate ? t('case.dupe') : t('case.new'))}</p>
        <div class="row gap center">
          ${run.canEquip && !run.preview ? `<button class="btn-primary" data-act="equip">${esc(t('case.equip'))}</button>` : ''}
          <button class="btn-ghost" data-act="close">${esc(t('case.close'))}</button>
        </div>`
      result.querySelector<HTMLButtonElement>('[data-act=close]')!.onclick = close
      const eq = result.querySelector<HTMLButtonElement>('[data-act=equip]')
      if (eq) eq.onclick = () => { run.onEquip?.(won!); close() }
      ;(eq ?? result.querySelector<HTMLButtonElement>('[data-act=close]'))!.focus()
    }
  })
}
