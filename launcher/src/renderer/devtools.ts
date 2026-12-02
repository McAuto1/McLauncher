import type { UiConfig } from '../shared/config'
import { cos, L } from './cosmetics'
import { $, esc } from './util'

/**
 * Dev tools, only for YesDrip. Toggle scene pieces and tabs, give cases and items, preview openings,
 * fire the easter eggs, and copy the UI setup so it can become everyone's default (content.json -> "ui").
 */
export const DEV_NAMES = ['yesdrip']
export const isDev = (name: string | undefined) => !!name && DEV_NAMES.includes(name.toLowerCase())

export const ELEMENTS: Array<{ id: string; label: string; css: string }> = [
  { id: 'village', label: '3D village', css: '.world-slot' },
  { id: 'tree', label: 'Christmas tree', css: '.tree-wrap' },
  { id: 'player', label: 'Your player', css: '.player-wrap' },
  { id: 'lights', label: 'String lights', css: '.lights-host' },
  { id: 'snow', label: 'Snow', css: '.scene canvas.snow' },
  { id: 'embers', label: 'Embers', css: '.scene canvas.embers' },
  { id: 'fireglow', label: 'Fire glow', css: '.fireglow' },
  { id: 'moon', label: 'Moon', css: '.moon' },
  { id: 'mountains', label: 'Mountains', css: '.mountains-far, .mountains-near' },
  { id: 'forest', label: 'Forest', css: '.forest-far' },
  { id: 'frost', label: 'Frost corners', css: '.frost-host' },
  { id: 'hero', label: 'Server title', css: '.hero-copy' },
  { id: 'today', label: 'Today card', css: '#today' },
  { id: 'music', label: 'Music player', css: '#music' },
  { id: 'server', label: 'Server icon (rail)', css: '.rail-server' }
]
export const TABS = ['home', 'advent', 'wardrobe', 'friends', 'mods', 'log']
export const DEFAULT_UI: UiConfig = { hide: [], tabs: [...TABS] }

const KEY = 'ml.devUi'

/** Clean up a config from content.json or localStorage. */
export function normalizeUi(raw: Partial<UiConfig> | undefined): UiConfig {
  const hide = (raw?.hide ?? []).filter((h) => ELEMENTS.some((e) => e.id === h))
  const tabs = (raw?.tabs ?? TABS).filter((t, i, a) => TABS.includes(t) && a.indexOf(t) === i)
  return { hide, tabs: tabs.length ? tabs : [...TABS] }
}

export function localUi(): Partial<UiConfig> | undefined {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined } catch { return undefined }
}

/** Hide scene pieces with one style tag, and show/reorder the tabs. */
export function applyUi(cfg: UiConfig): void {
  let style = document.getElementById('ui-config') as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = 'ui-config'
    document.head.appendChild(style)
  }
  const css = ELEMENTS.filter((e) => cfg.hide.includes(e.id)).map((e) => e.css).join(', ')
  style.textContent = css ? `${css} { display: none !important; }` : ''
  const list = document.querySelector('.tabs')!
  for (const id of TABS) {
    const tab = list.querySelector<HTMLElement>(`[data-page="${id}"]`)
    if (tab) tab.hidden = !cfg.tabs.includes(id)
  }
  for (const id of cfg.tabs) {
    const tab = list.querySelector(`[data-page="${id}"]`)
    if (tab) list.appendChild(tab)
  }
}

export interface DevCtx {
  defaults: () => UiConfig
  current: () => UiConfig
  set: (cfg: UiConfig, persist: boolean) => void
  me: () => string
  toast: (text: string) => void
  copy: (text: string) => Promise<void>
  grant: (player: string, caseId: string, count: number) => Promise<string>
  give: (player: string, item: string) => Promise<string>
  preview: (caseId: string) => void
  eggs: Record<string, () => void>
  close: () => void
}

const TAB_NAMES: Record<string, string> = { home: 'Play', advent: 'Advent', wardrobe: 'Wardrobe', friends: 'Friends', mods: 'Mods', log: 'Game log' }

export function renderDev(ctx: DevCtx): void {
  const cfg = ctx.current()
  const host = $('devtools-body')
  const cases = cos.catalog?.cases ?? []
  const items = cos.catalog?.items ?? []
  const caseOpts = cases.map((c) => `<option value="${esc(c.id)}">${esc(L(c.name))}</option>`).join('')
  const groups = ['cape', 'hat', 'name', 'trail', 'card']
    .map((g) => `<optgroup label="${g}">${items.filter((i) => i.type === g).map((i) => `<option value="${esc(i.id)}">${esc(L(i.name))} (${i.rarity}${i.enabled === false ? ', off' : ''})</option>`).join('')}</optgroup>`)
    .join('')
  const order = [...cfg.tabs, ...TABS.filter((t) => !cfg.tabs.includes(t))]

  host.innerHTML = `
    <p class="muted small">Changes here only affect this PC. Press "Copy UI settings" and send the text to make them everyone's default.</p>
    <section class="set-group">
      <h3 class="title-sm">Scene and layout</h3>
      <div class="dev-checks">${ELEMENTS.map((e) => `<label class="check"><input type="checkbox" data-el="${e.id}" ${cfg.hide.includes(e.id) ? '' : 'checked'}><span>${esc(e.label)}</span></label>`).join('')}</div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Tabs</h3>
      <ul class="dev-tabs">${order.map((id) => `<li><label class="check"><input type="checkbox" data-tab="${id}" ${cfg.tabs.includes(id) ? 'checked' : ''}><span>${TAB_NAMES[id]}</span></label><span class="row"><button class="icon-btn sm" data-up="${id}" aria-label="Move ${TAB_NAMES[id]} up">▲</button><button class="icon-btn sm" data-down="${id}" aria-label="Move ${TAB_NAMES[id]} down">▼</button></span></li>`).join('')}</ul>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Give cases</h3>
      <label class="field"><span>Player</span><input class="input" id="dev-player" value="${esc(ctx.me())}" spellcheck="false"></label>
      <div class="dev-row">
        <label class="field"><span>Case</span><select class="input" id="dev-case">${caseOpts}</select></label>
        <label class="field"><span>How many</span><input class="input" id="dev-count" type="number" min="1" max="50" value="1"></label>
      </div>
      <div class="row gap"><button class="btn-primary" id="dev-grant">Give cases</button><button class="btn-ghost" id="dev-preview">Preview opening</button></div>
      <label class="field"><span>Item</span><select class="input" id="dev-item">${groups}</select></label>
      <div class="row gap"><button class="btn-ghost" id="dev-give">Give item</button></div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Easter eggs</h3>
      <div class="row gap wrap">${Object.keys(ctx.eggs).map((k) => `<button class="btn-ghost" data-egg="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Share</h3>
      <div class="row gap wrap"><button class="btn-primary" id="dev-copy">Copy UI settings</button><button class="btn-ghost" id="dev-reset">Reset to defaults</button></div>
    </section>`

  const update = (next: UiConfig) => {
    ctx.set(next, true)
    renderDev(ctx)
  }
  host.querySelectorAll<HTMLInputElement>('[data-el]').forEach((el) => {
    el.onchange = () => {
      const id = el.dataset.el!
      const hide = el.checked ? cfg.hide.filter((h) => h !== id) : [...cfg.hide, id]
      update({ ...cfg, hide })
    }
  })
  host.querySelectorAll<HTMLInputElement>('[data-tab]').forEach((el) => {
    el.onchange = () => {
      const id = el.dataset.tab!
      const tabs = el.checked ? order.filter((t) => t === id || cfg.tabs.includes(t)) : cfg.tabs.filter((t) => t !== id)
      if (!tabs.length) return renderDev(ctx)
      update({ ...cfg, tabs })
    }
  })
  const move = (id: string, dir: number) => {
    const tabs = [...order]
    const i = tabs.indexOf(id)
    const j = i + dir
    if (j < 0 || j >= tabs.length) return
    ;[tabs[i], tabs[j]] = [tabs[j], tabs[i]]
    update({ ...cfg, tabs: tabs.filter((t) => cfg.tabs.includes(t)) })
  }
  host.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) => (b.onclick = () => move(b.dataset.up!, -1)))
  host.querySelectorAll<HTMLButtonElement>('[data-down]').forEach((b) => (b.onclick = () => move(b.dataset.down!, 1)))

  const player = () => $<HTMLInputElement>('dev-player').value.trim() || ctx.me()
  const busy = async (btn: HTMLButtonElement, fn: () => Promise<string>) => {
    btn.disabled = true
    try { ctx.toast(await fn()) } catch (e) { ctx.toast(e instanceof Error ? e.message : String(e)) } finally { btn.disabled = false }
  }
  $<HTMLButtonElement>('dev-grant').onclick = (e) =>
    busy(e.currentTarget as HTMLButtonElement, () =>
      ctx.grant(player(), $<HTMLSelectElement>('dev-case').value, Math.max(1, Math.min(50, Number($<HTMLInputElement>('dev-count').value) || 1))))
  $<HTMLButtonElement>('dev-give').onclick = (e) =>
    busy(e.currentTarget as HTMLButtonElement, () => ctx.give(player(), $<HTMLSelectElement>('dev-item').value))
  $<HTMLButtonElement>('dev-preview').onclick = () => {
    ctx.close()
    ctx.preview($<HTMLSelectElement>('dev-case').value)
  }
  host.querySelectorAll<HTMLButtonElement>('[data-egg]').forEach((b) => {
    b.onclick = () => {
      ctx.close()
      ctx.eggs[b.dataset.egg!]()
    }
  })
  $<HTMLButtonElement>('dev-copy').onclick = async () => {
    await ctx.copy(JSON.stringify({ ui: ctx.current() }, null, 2))
    ctx.toast('UI settings copied. Paste them to Claude to make them the default.')
  }
  $<HTMLButtonElement>('dev-reset').onclick = () => {
    localStorage.removeItem(KEY)
    ctx.set(ctx.defaults(), false)
    renderDev(ctx)
  }
}

export function saveLocalUi(cfg: UiConfig): void {
  localStorage.setItem(KEY, JSON.stringify(cfg))
}
