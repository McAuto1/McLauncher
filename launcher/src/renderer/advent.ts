import type { CaseType } from '../shared/config'
import { caseById, caseForDoor, cos, doorLabel, doors, iconHtml, itemById, L, rarityOf, tileHtml, today } from './cosmetics'
import { t } from './i18n'
import { sfx } from './sfx'
import { $, esc } from './util'

export interface AdventCtx {
  signedIn: () => boolean
  /** The content.json event for a December day, if any. */
  event: (date: string) => { title: string; detail?: string } | undefined
  open: (req: { door: string } | { bonus: string }) => Promise<void>
}

let selected = ''
let busy = false

const gem = (c: CaseType | undefined) => (c ? `<i class="gem" style="--a:${c.colors[0]};--b:${c.colors[1]}" aria-hidden="true"></i>` : '')

function doorState(date: string): 'opened' | 'today' | 'missed' | 'locked' {
  if (cos.me?.doors[date]) return 'opened'
  const now = today()
  return date === now ? 'today' : date < now ? 'missed' : 'locked'
}

export function renderAdvent(ctx: AdventCtx): void {
  const list = doors()
  const now = today()
  if (!selected || !list.includes(selected)) selected = list.includes(now) ? now : list[0]
  $('advent-sub').textContent = t('advent.sub')

  const grid = $('advent')
  grid.innerHTML = list
    .map((date) => {
      const c = caseForDoor(date)
      const st = doorState(date)
      const won = itemById(cos.me?.doors[date])
      return `<button class="door ${st === 'today' ? 'is-today' : st}${c?.when === 'special' ? ' special' : ''}${date === selected ? ' selected' : ''}"
        data-date="${date}" style="--a:${c?.colors[0]};--b:${c?.colors[1]}" aria-label="${esc(`${doorLabel(date)}, ${L(c?.name)}`)}">
        <span class="door-num">${Number(date.slice(8))}</span>
        ${won ? `<span class="door-won">${iconHtml(won, 22)}</span>` : gem(c)}
      </button>`
    })
    .join('')
  grid.querySelectorAll<HTMLButtonElement>('.door').forEach((b) => {
    b.onclick = () => {
      selected = b.dataset.date!
      grid.querySelectorAll('.door').forEach((x) => x.classList.toggle('selected', x === b))
      sfx.door()
      renderDetail(ctx)
    }
  })
  renderDetail(ctx)
  renderBonus(ctx)
}

function oddsHtml(c: CaseType): string {
  const rows = Object.entries(c.odds)
    .filter(([, w]) => w > 0)
    .map(([r, w]) => {
      const rr = rarityOf(r as never)
      return `<li style="--r:${rr?.color}"><span>${esc(L(rr?.name))}</span><i style="--w:${w}%"></i><b>${w}%</b></li>`
    })
    .join('')
  return `<h4 class="eyebrow-title">${esc(t('advent.odds'))}</h4><ul class="odds">${rows}</ul>`
}

function blocker(): string {
  if (!cos.catalog) return t('advent.offline')
  if (!cos.me) return cos.meError ? t('advent.offline') : t('advent.signin')
  return ''
}

function renderDetail(ctx: AdventCtx): void {
  const box = $('advent-detail')
  const c = caseForDoor(selected)
  if (!c) {
    box.innerHTML = `<p class="muted">${esc(t('advent.offline'))}</p>`
    return
  }
  const st = doorState(selected)
  const ev = ctx.event(selected)
  const won = itemById(cos.me?.doors[selected])
  const why = ctx.signedIn() ? blocker() : t('advent.signin')

  let body = ''
  if (st === 'opened' && won) {
    body = `<p class="eyebrow-title">${esc(t('advent.opened'))}</p>${tileHtml(won, { size: 72, cls: 'tile-lg' })}`
  } else if (st === 'locked') {
    body = `<div class="case-box locked" aria-hidden="true"></div><p class="muted">${esc(t('advent.lockedOn', { date: doorLabel(selected) }))}</p>`
  } else {
    body = `<div class="case-box" aria-hidden="true"></div>
      ${st === 'missed' ? `<p class="muted small">${esc(t('advent.missed'))}</p>` : ''}
      <button class="btn-primary" id="btn-open-door" ${why || busy ? 'disabled' : ''}>${esc(t('advent.open'))}</button>
      ${why ? `<p class="muted small">${esc(why)}</p>` : ''}`
  }

  box.style.setProperty('--a', c.colors[0])
  box.style.setProperty('--b', c.colors[1])
  box.innerHTML = `
    <p class="when">${esc(doorLabel(selected))}</p>
    <h3 class="case-name">${gem(c)}${esc(L(c.name))}</h3>
    ${c.when === 'special' ? `<p class="small best">${esc(t('advent.best'))}</p>` : ''}
    <div class="detail-main">${body}</div>
    ${ev ? `<div class="event"><h4 class="eyebrow-title">${esc(t('advent.event'))}</h4><p><b>${esc(ev.title)}</b></p>${ev.detail ? `<p class="muted small">${esc(ev.detail)}</p>` : ''}</div>` : ''}
    ${oddsHtml(c)}`
  const btn = box.querySelector<HTMLButtonElement>('#btn-open-door')
  if (btn) btn.onclick = () => run(ctx, { door: selected }, btn)
}

function renderBonus(ctx: AdventCtx): void {
  const box = $('advent-bonus')
  const entries = Object.entries(cos.me?.bonus ?? {}).filter(([, n]) => n > 0)
  box.innerHTML = `<h4 class="eyebrow-title">${esc(t('advent.bonus'))}</h4>${
    entries.length
      ? `<ul class="bonus-list">${entries
          .map(([id, n]) => {
            const c = caseById(id)
            return `<li>${gem(c)}<span>${esc(L(c?.name) || id)}</span><b>×${n}</b><button class="btn-ghost" data-bonus="${esc(id)}" ${busy ? 'disabled' : ''}>${esc(t('advent.open'))}</button></li>`
          })
          .join('')}</ul>`
      : `<p class="muted small">${esc(t('advent.bonusNone'))}</p>`
  }`
  box.querySelectorAll<HTMLButtonElement>('[data-bonus]').forEach((b) => {
    b.onclick = () => run(ctx, { bonus: b.dataset.bonus! }, b)
  })
}

async function run(ctx: AdventCtx, req: { door: string } | { bonus: string }, btn: HTMLButtonElement): Promise<void> {
  if (busy) return
  busy = true
  btn.disabled = true
  try {
    await ctx.open(req)
  } finally {
    busy = false
    renderAdvent(ctx)
  }
}
