import type { CaseType, Catalog, CatalogItem, L10n, Me, PublicPlayer, Rarity, Slot } from '../shared/config'
import { esc, head } from './util'
import { lang, t } from './i18n'
import { statusText, testTag, type Activity } from './chat'

/** Everything the renderer knows about cases and items. Filled by main.ts. */
export const cos = {
  catalog: null as Catalog | null,
  me: null as Me | null,
  meError: '',
  players: [] as PublicPlayer[],
  playersOk: false,
  /** Server date (YYYY-MM-DD) and the first advent door, from /api/ping or /api/me. */
  today: '',
  firstDoor: '',
  lastDoor: ''
}

export const L = (n: L10n | undefined) => (n ? n[lang()] ?? n.en : '')
export const media = (path: string) => `mlmedia://cosmetics/${path.split('/').map(encodeURIComponent).join('/')}`
export const itemById = (id: string | undefined | null) => (id ? cos.catalog?.items.find((i) => i.id === id) : undefined)
export const rarityOf = (id: Rarity | undefined) => cos.catalog?.rarities.find((r) => r.id === id)
export const rarityIndex = (id: Rarity) => cos.catalog?.rarities.findIndex((r) => r.id === id) ?? 0
export const caseById = (id: string) => cos.catalog?.cases.find((c) => c.id === id)
export const itemsOf = (slot: Slot) => cos.catalog?.items.filter((i) => i.type === slot) ?? []

// ---------- advent dates ----------

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const localToday = () => iso(new Date())
export const today = () => cos.today || localToday()

/** Doors in the calendar: 4 weeks from December 14 (the server's /api/ping says the real first and last door). */
export const ADVENT_DAYS = 28
export function doors(): string[] {
  let first = cos.firstDoor
  if (!first) {
    const now = new Date(`${today()}T12:00:00`)
    first = `${now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()}-12-14`
  }
  const out: string[] = []
  for (let d = new Date(`${first}T12:00:00`); out.length < 60; d.setDate(d.getDate() + 1)) {
    const day = iso(d)
    out.push(day)
    if (cos.lastDoor ? day >= cos.lastDoor : out.length >= ADVENT_DAYS) break
  }
  return out
}

/** Same rule as the plugin (Cases.java): special days > Sunday > Saturday > other days. */
export function caseForDoor(date: string): CaseType | undefined {
  const c = cos.catalog
  if (!c) return undefined
  const when = c.specialDays.includes(date.slice(5))
    ? 'special'
    : ({ 0: 'sunday', 6: 'saturday' } as Record<number, string>)[new Date(`${date}T12:00:00`).getDay()] ?? 'weekday'
  return c.cases.find((x) => x.when === when)
}

export function doorLabel(date: string): string {
  const d = Number(date.slice(8))
  return date.slice(5, 7) === '01' ? t('advent.dayJan', { d }) : t('advent.day', { d })
}

// ---------- art ----------

// Single quotes, with every ' in the SVG escaped: these go inside style="..." attributes.
const svgUrl = (body: string, w: number, h: number) =>
  `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`).replace(/'/g, '%27')}')`

/** Background patterns for profile cards. Drawn in the accent color, over the card's gradient. */
export function patternBg(pattern: string, accent: string): string {
  const a = accent
  switch (pattern) {
    case 'snow':
      return svgUrl(`<g fill='${a}'><circle cx='8' cy='10' r='1.6' opacity='.7'/><circle cx='34' cy='6' r='1' opacity='.5'/><circle cx='52' cy='26' r='2' opacity='.6'/><circle cx='20' cy='38' r='1.2' opacity='.5'/><circle cx='44' cy='50' r='1.4' opacity='.7'/><circle cx='6' cy='54' r='1' opacity='.4'/></g>`, 60, 60)
    case 'pines':
      return svgUrl(`<g fill='${a}' opacity='.35'><path d='M12 4l8 14h-4l6 10H2l6-10H4z'/><path d='M40 18l6 11h-3l5 8H30l5-8h-3z'/></g>`, 56, 44)
    case 'embers':
      return svgUrl(`<g fill='${a}'><circle cx='10' cy='40' r='1.6' opacity='.8'/><circle cx='28' cy='22' r='1.1' opacity='.6'/><circle cx='46' cy='34' r='2' opacity='.5'/><circle cx='38' cy='8' r='1' opacity='.7'/></g>`, 54, 50)
    case 'stripes':
      return `repeating-linear-gradient(135deg, ${a}55 0 10px, transparent 10px 22px)`
    case 'petals':
      return svgUrl(`<g fill='${a}'><g opacity='.55' transform='translate(12 12)'><ellipse rx='2.2' ry='3.6' transform='rotate(0) translate(0 -3)'/><ellipse rx='2.2' ry='3.6' transform='rotate(72) translate(0 -3)'/><ellipse rx='2.2' ry='3.6' transform='rotate(144) translate(0 -3)'/><ellipse rx='2.2' ry='3.6' transform='rotate(216) translate(0 -3)'/><ellipse rx='2.2' ry='3.6' transform='rotate(288) translate(0 -3)'/></g><rect x='38' y='10' width='3' height='3' opacity='.5' transform='rotate(25 39.5 11.5)'/><rect x='30' y='34' width='2.6' height='2.6' opacity='.4' transform='rotate(-20 31 35)'/><rect x='8' y='38' width='2.2' height='2.2' opacity='.45'/><rect x='46' y='42' width='3' height='3' opacity='.35' transform='rotate(40 47 43)'/></g>`, 56, 52)
    case 'aurora':
      return `linear-gradient(170deg, transparent 20%, ${a}40 35%, transparent 50%), linear-gradient(160deg, transparent 45%, ${a}30 60%, transparent 75%)`
    case 'sparkle':
      return svgUrl(`<g fill='${a}'><path d='M12 4l1.6 5.4L19 11l-5.4 1.6L12 18l-1.6-5.4L5 11l5.4-1.6z' opacity='.8'/><path d='M40 26l1 3.2 3.2 1-3.2 1-1 3.2-1-3.2-3.2-1 3.2-1z' opacity='.6'/></g>`, 52, 44)
    case 'cash':
      return svgUrl(`<g fill='${a}' font-family='Georgia,serif' font-weight='700'><text x='6' y='20' font-size='15' opacity='.45'>$</text><text x='34' y='44' font-size='11' opacity='.3'>$</text><rect x='30' y='8' width='18' height='9' rx='1.5' opacity='.22'/><rect x='4' y='34' width='18' height='9' rx='1.5' opacity='.18'/></g>`, 56, 52)
    default:
      return 'none'
  }
}

export function gradientText(colors: string[] | undefined): string {
  if (!colors?.length) return ''
  const bg = colors.length === 1 ? colors[0] : `linear-gradient(90deg, ${colors.join(', ')})`
  return `background:${bg};-webkit-background-clip:text;background-clip:text;color:transparent;`
}

/** The front of a cape, cropped from its texture (512x256, front panel at 8,8 size 80x128). */
function capeIcon(it: CatalogItem, h: number): string {
  const s = h / 128
  const w = Math.round(80 * s)
  return `<span class="ico-cape" style="width:${w}px;height:${h}px;background-image:url('${media(it.texture!)}');background-size:${512 * s}px ${256 * s}px;background-position:${-8 * s}px ${-8 * s}px"></span>`
}

/** A little picture of the particles each trail leaves, so no two look alike. */
function trailIcon(it: CatalogItem, size: number): string {
  const c = it.colors?.length ? it.colors : ['#ffffff']
  const col = (i: number) => c[i % c.length]
  const pts: Array<[number, number]> = [[7, 32], [14, 24], [21, 29], [27, 17], [33, 22], [38, 10]]
  const each = (f: (x: number, y: number, r: number, i: number) => string) =>
    pts.map(([x, y], i) => f(x, y, 1.4 + i * 0.4, i)).join('')
  let body: string
  switch (it.particle) {
    case 'SNOWFLAKE':
      body = each((x, y, r, i) => `<g stroke="${col(i)}" stroke-width="0.9" stroke-linecap="round"><path d="M${x} ${y - r * 1.4}V${y + r * 1.4}M${x - r * 1.2} ${y - r * 0.7}L${x + r * 1.2} ${y + r * 0.7}M${x - r * 1.2} ${y + r * 0.7}L${x + r * 1.2} ${y - r * 0.7}"/></g>`)
      break
    case 'CHERRY_LEAVES':
      body = each((x, y, r, i) => `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" rx="0.4" fill="${col(i)}" transform="rotate(${i * 27} ${x} ${y})" opacity="${0.6 + i * 0.07}"/>`)
      break
    case 'SMALL_FLAME':
      body = each((x, y, r, i) => `<path d="M${x} ${y - r * 2.2}C${x + r * 1.4} ${y - r * 0.6} ${x + r} ${y + r} ${x} ${y + r}C${x - r} ${y + r} ${x - r * 1.4} ${y - r * 0.6} ${x} ${y - r * 2.2}Z" fill="${col(i)}"/><circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="#fff3c4"/>`)
      break
    case 'HAPPY_VILLAGER':
      body = each((x, y, r, i) => `<path d="M${x - r * 0.4} ${y - r * 1.6}h${r * 0.8}v${r * 1.2}h${r * 1.2}v${r * 0.8}h-${r * 1.2}v${r * 1.2}h-${r * 0.8}v-${r * 1.2}h-${r * 1.2}v-${r * 0.8}h${r * 1.2}z" fill="${col(i)}"/>`)
      break
    case 'DUST': {
      // a swirl, like the helix it draws around you
      const dots = Array.from({ length: 14 }, (_, k) => {
        const t = k / 13
        const x = 6 + t * 32 + Math.sin(t * Math.PI * 4) * 4
        const y = 34 - t * 26 + Math.cos(t * Math.PI * 4) * 4
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.2 + t * 1.4).toFixed(2)}" fill="${col(k)}"/>`
      })
      body = dots.join('')
      break
    }
    case 'NOTE':
      body = each((x, y, r, i) => `<g fill="${col(i)}"><ellipse cx="${x}" cy="${y}" rx="${r * 1.1}" ry="${r * 0.8}" transform="rotate(-20 ${x} ${y})"/><rect x="${x + r * 0.8}" y="${y - r * 3.2}" width="1.1" height="${r * 3.2}"/><path d="M${x + r * 0.8 + 1.1} ${y - r * 3.2}q${r * 1.4} ${r * 0.6} ${r * 1.1} ${r * 1.6}" stroke="${col(i)}" stroke-width="1" fill="none"/></g>`)
      break
    case 'REVERSE_PORTAL':
      body = each((x, y, r, i) => `<rect x="${x - r * 0.8}" y="${y - r * 0.8}" width="${r * 1.6}" height="${r * 1.6}" fill="${col(i)}"/><rect x="${x + r * 1.2}" y="${y - r * 2.2}" width="${r * 0.8}" height="${r * 0.8}" fill="${col(i + 1)}" opacity=".7"/>`)
      break
    case 'ENCHANT': {
      const glyphs = ['M0 -3v6M-2 -1h4', 'M-2 -3h4l-4 6h4', 'M-2 3v-6l4 3-4 3', 'M0 -3l2 3-2 3-2-3z', 'M-2 -2h4M-2 2h4M0 -3v6', 'M-2 3l2-6 2 6']
      body = each((x, y, r, i) => `<path d="${glyphs[i]}" transform="translate(${x} ${y}) scale(${(r / 2).toFixed(2)})" stroke="${col(i)}" stroke-width="${(2 / r).toFixed(2)}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`)
      break
    }
    case 'END_ROD':
      body = `<path d="M4 36L36 8" stroke="${col(1)}" stroke-width="1.2" stroke-linecap="round" opacity=".35"/>` +
        each((x, y, r, i) => `<path d="M${x} ${y - r * 1.9}L${x + r * 0.45} ${y - r * 0.45}L${x + r * 1.9} ${y}L${x + r * 0.45} ${y + r * 0.45}L${x} ${y + r * 1.9}L${x - r * 0.45} ${y + r * 0.45}L${x - r * 1.9} ${y}L${x - r * 0.45} ${y - r * 0.45}Z" fill="${col(i)}"/>`)
      break
    default:
      body = each((x, y, r, i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col(i)}" opacity="${0.45 + i * 0.1}"/>`)
  }
  return `<svg class="ico-trail" viewBox="0 0 44 40" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`
}

function cardIcon(it: CatalogItem, size: number): string {
  const c = it.card!
  return `<span class="ico-card" style="width:${size}px;height:${Math.round(size * 0.72)}px;background:${patternBg(c.pattern, c.accent)}, linear-gradient(135deg, ${c.colors[0]}, ${c.colors[1]})"></span>`
}

/** A picture of any item, sized to fit a `size` px square. */
export function iconHtml(it: CatalogItem | undefined, size = 64): string {
  if (!it) return ''
  switch (it.type) {
    case 'cape':
      return it.texture ? capeIcon(it, size) : ''
    case 'hat':
      return `<img class="ico-hat" src="${media(`icons/${it.id}.png`)}" width="${size}" height="${size}" alt="">`
    case 'name':
      return `<span class="ico-name" style="font-size:${Math.round(size * 0.42)}px;${gradientText(it.colors)}">Aa</span>`
    case 'trail':
      return trailIcon(it, size)
    case 'card':
      return it.card ? cardIcon(it, size) : ''
  }
}

/** Item tile used in the case strip, the wardrobe and the odds list. */
export function tileHtml(it: CatalogItem, opts: { size?: number; cls?: string; extra?: string } = {}): string {
  const r = rarityOf(it.rarity)
  return `<div class="tile ${opts.cls ?? ''}" style="--r:${r?.color ?? '#fff'}" data-id="${esc(it.id)}" data-rarity="${it.rarity}">
    <div class="tile-art">${iconHtml(it, opts.size ?? 64)}</div>
    <div class="tile-name">${esc(L(it.name))}</div>${opts.extra ?? ''}
  </div>`
}

// ---------- profile cards ----------

export interface CardData {
  name: string
  uuid: string
  equipped: Partial<Record<Slot, string>>
  items?: number
  best?: Rarity
  online?: boolean
  lastSeen?: number
  you?: boolean
  /** A test profile or test friend (shows a Test tag). */
  test?: boolean
  /** Their chat id, if they are in the chat (shows a Message button). */
  chatId?: string
  /** Friends: what they're doing right now (replaces online). */
  status?: { activity: Activity; dnd: boolean }
  /** Friends: chat id to unfriend (shows a remove button). */
  removeId?: string
}

function seen(ts: number | undefined): string {
  if (!ts) return ''
  const secs = Math.round(ts - Date.now() / 1000)
  const rtf = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' })
  const abs = Math.abs(secs)
  const [n, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 3600 ? [Math.round(secs / 60), 'minute'] : abs < 86400 ? [Math.round(secs / 3600), 'hour'] : [Math.round(secs / 86400), 'day']
  return t('card.seen', { when: rtf.format(n, unit) })
}

/** A Discord-style profile card: banner from the card item, head, colored name, what they wear. */
export function cardHtml(p: CardData): string {
  const card = itemById(p.equipped.card)?.card ?? { colors: ['#1c3160', '#2a4478'], pattern: 'snow', accent: '#9fd3ff' }
  const name = itemById(p.equipped.name)
  const wear = (['cape', 'hat', 'trail'] as Slot[])
    .map((s) => itemById(p.equipped[s]))
    .filter((x): x is CatalogItem => !!x)
  const st = p.status
  const on = st ? st.activity !== 'offline' : !!p.online
  const state = st
    ? (st.activity === 'offline' ? seen(p.lastSeen) || t('presence.offline') : statusText(st))
    : p.online === undefined ? '' : p.online ? t('friends.online') : seen(p.lastSeen) || t('friends.offline')
  const dot = st
    ? `<i class="pcard-dot st-${st.dnd ? 'dnd' : st.activity}" title="${esc(statusText(st))}"></i>`
    : p.online !== undefined ? '<i class="pcard-dot"></i>' : ''
  const dm = p.chatId && !p.you
    ? `<button class="pcard-dm" data-chat-id="${esc(p.chatId)}" title="${esc(t('friends.message'))}" aria-label="${esc(t('friends.message'))}"><svg><use href="#i-chat"/></svg></button>`
    : ''
  return `<article class="pcard${on ? ' is-on' : ''}${st ? ` st-is-${st.activity}` : ''}" style="--c1:${card.colors[0]};--c2:${card.colors[1]};--accent:${card.accent}">
    <div class="pcard-banner" style="background:${patternBg(card.pattern, card.accent)}, linear-gradient(135deg, ${card.colors[0]}, ${card.colors[1]})"></div>
    <div class="pcard-body">
      <div class="pcard-top">
        <div class="pcard-avatar"><img src="${head(p.uuid || p.name, 64)}" alt="" width="44" height="44">${dot}</div>
        <div class="pcard-id">
          <h3 class="pcard-name"><span style="${gradientText(name?.colors)}">${esc(p.name)}</span>${testTag(p)}</h3>
          ${state ? `<p class="pcard-state">${esc(state)}</p>` : ''}
        </div>
      </div>
      <div class="pcard-foot">
        <div class="pcard-wear">${wear.length ? wear.map((w) => `<span class="pcard-item" title="${esc(L(w.name))}" style="--r:${rarityOf(w.rarity)?.color}">${iconHtml(w, 22)}</span>`).join('') : `<span class="pcard-none">${esc(t('card.nothing'))}</span>`}</div>
        ${p.items !== undefined ? `<span class="pcard-count">${esc(t('card.items', { n: p.items }))}</span>` : ''}
        ${dm}
      </div>
      ${p.removeId ? `<button class="pcard-remove" data-unfriend="${esc(p.removeId)}" title="${esc(t('friends.remove'))}" aria-label="${esc(t('friends.remove'))}"><svg><use href="#i-x"/></svg></button>` : ''}
    </div>
  </article>`
}

/** Card data for the signed-in player from /api/me. */
export function myCard(name: string, uuid: string): CardData {
  const me = cos.me
  let best: Rarity | undefined
  let bi = -1
  for (const id of Object.keys(me?.owned ?? {})) {
    const it = itemById(id)
    if (it && rarityIndex(it.rarity) > bi) {
      bi = rarityIndex(it.rarity)
      best = it.rarity
    }
  }
  return { name, uuid, equipped: me?.equipped ?? {}, items: me ? Object.keys(me.owned).filter((id) => itemById(id)).length : undefined, best, you: true }
}
