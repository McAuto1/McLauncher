import { SLOTS, type Account, type Slot } from '../shared/config'
import { cardHtml, cos, itemsOf, myCard, tileHtml } from './cosmetics'
import { t, type Key } from './i18n'
import { SkinView, type Look } from './skin'
import { $, esc } from './util'

export interface WardrobeCtx {
  account: () => Account | null
  equip: (slot: Slot, item: string | null) => Promise<void>
  look: () => Look
  lookBase: string
}

let slot: Slot = 'cape'
let view: SkinView | null = null
let viewFor = ''

export function renderWardrobe(ctx: WardrobeCtx): void {
  const acc = ctx.account()
  const me = cos.me
  const all = cos.catalog?.items.filter((i) => i.enabled !== false) ?? []
  const owned = me ? Object.keys(me.owned).filter((id) => all.some((i) => i.id === id)).length : 0
  $('wardrobe-sub').textContent = me ? t('wardrobe.sub', { n: owned, m: all.length }) : !acc ? t('wardrobe.signin') : cos.meError ? t('wardrobe.offline') : ''

  const tabs = $('wardrobe-slots')
  tabs.innerHTML = SLOTS.map(
    (s) => `<button role="tab" data-slot="${s}" aria-selected="${s === slot}">${esc(t(`slot.${s}` as Key))}</button>`
  ).join('')
  tabs.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => {
    b.onclick = () => {
      slot = b.dataset.slot as Slot
      renderWardrobe(ctx)
    }
  })
  $('wardrobe-hint').textContent = t(`wardrobe.hint.${slot}` as Key)

  const equipped = me?.equipped[slot]
  const items = itemsOf(slot)
  const grid = $('wardrobe-items')
  grid.innerHTML = items
    .map((it) => {
      const soon = it.enabled === false
      const mine = !!me?.owned[it.id]
      const cls = soon ? 'is-soon' : mine ? (equipped === it.id ? 'is-on owned' : 'owned') : 'is-locked'
      const extra = soon
        ? `<span class="tile-tag">${esc(t('wardrobe.soon'))}</span>`
        : !mine && it.secret
          ? `<span class="tile-tag secret" title="${esc(t('wardrobe.secretHint'))}">${esc(t('wardrobe.secret'))}</span>`
        : !mine
          ? `<svg class="tile-lock" role="img" aria-label="${esc(t('wardrobe.locked'))}"><title>${esc(t('wardrobe.locked'))}</title><use href="#i-lock"/></svg>`
          : equipped === it.id
            ? `<span class="tile-tag on">${esc(t('wardrobe.wearing'))}</span>`
            : ''
      return `<button class="tile-btn" ${mine && !soon ? '' : 'disabled'} data-item="${esc(it.id)}" aria-pressed="${equipped === it.id}">${tileHtml(it, { size: 64, cls, extra })}</button>`
    })
    .join('')
  grid.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.item!
      await ctx.equip(slot, me?.equipped[slot] === id ? null : id)
      renderWardrobe(ctx)
    }
  })

  $('wardrobe-card').innerHTML = acc ? cardHtml(myCard(acc.name, acc.uuid)) : ''
  view?.setLook(ctx.look(), ctx.lookBase)
}

/** The 3D preview only lives while the Wardrobe is open, to save the GPU. */
export function wardrobeVisible(on: boolean, ctx: WardrobeCtx): void {
  const acc = ctx.account()
  const key = acc?.skin ? `${acc.uuid}:${acc.skin.length}` : ''
  $('wardrobe-stage').hidden = !key
  if (on && key && (!view || viewFor !== key)) {
    view?.dispose()
    const slotEl = $('wardrobe-stage')
    slotEl.innerHTML = ''
    view = new SkinView(slotEl, acc!.skin!, !!acc!.slim, { width: 240, height: 320, facing: 'still' })
    viewFor = key
    view.setLook(ctx.look(), ctx.lookBase)
  } else if (!on || !key) {
    view?.dispose()
    view = null
    viewFor = ''
  }
}
