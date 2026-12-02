import { SLOTS, type Me, type PublicPlayer, type Rarity, type Slot, type UiConfig } from '../shared/config'
import { cos, itemById, L, rarityIndex } from './cosmetics'
import { $, esc } from './util'

// ---------- test profile and test friends (this PC only, never sent to the server) ----------

type Look = Partial<Record<Slot, string>>
export interface FakeProfile { name: string; equipped: Look; doors: Record<string, string> }
export interface FakeFriend { name: string; online: boolean; equipped: Look; lastSeen: number }

const PKEY = 'ml.devProfile'
const FKEY = 'ml.devFriends'
const read = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}
export const fake = {
  profile: read<FakeProfile | null>(PKEY, null),
  friends: read<FakeFriend[]>(FKEY, [])
}
export function saveFake(): void {
  if (fake.profile) localStorage.setItem(PKEY, JSON.stringify(fake.profile))
  else localStorage.removeItem(PKEY)
  localStorage.setItem(FKEY, JSON.stringify(fake.friends))
}

const enabledItems = () => cos.catalog?.items.filter((i) => i.enabled !== false) ?? []

/** A random outfit: each slot has a fair chance of something from the catalog. */
export function randomLook(): Look {
  const out: Look = {}
  for (const slot of SLOTS) {
    const pool = enabledItems().filter((i) => i.type === slot)
    if (pool.length && Math.random() < 0.8) out[slot] = pool[Math.floor(Math.random() * pool.length)].id
  }
  return out
}

/** The test profile owns every item, so any cape, hat or card can be tried on. */
export function fakeMe(today: string): Me {
  const p = fake.profile!
  const owned: Record<string, number> = {}
  for (const i of enabledItems()) owned[i.id] = 1
  return { uuid: p.name, name: p.name, admin: false, today, owned, doors: { ...p.doors }, bonus: {}, equipped: { ...p.equipped } }
}

/** Test friends in the same shape the server sends. */
export function fakePlayers(): PublicPlayer[] {
  return fake.friends.map((f) => {
    const ids = Object.values(f.equipped).filter((x): x is string => !!x)
    let best: Rarity | undefined
    for (const id of ids) {
      const it = itemById(id)
      if (it && (!best || rarityIndex(it.rarity) > rarityIndex(best))) best = it.rarity
    }
    return { uuid: f.name, name: f.name, equipped: { ...f.equipped }, items: ids.length, best, online: f.online, lastSeen: f.lastSeen }
  })
}

const NAMES = ['Snowdrift', 'PinePixel', 'FrostByte', 'CocoaMug', 'TinselTown', 'Mistletoad', 'Gingersnap', 'Hollyhock', 'Sleighbell', 'Icicle_', 'Yulelog', 'Nutcracker']
function freeName(): string {
  const taken = new Set(fake.friends.map((f) => f.name.toLowerCase()))
  const left = NAMES.filter((n) => !taken.has(n.toLowerCase()))
  return left.length ? left[Math.floor(Math.random() * left.length)] : `Tester${fake.friends.length + 1}`
}
function newFriend(name?: string, online = Math.random() < 0.5): FakeFriend {
  return { name: name || freeName(), online, equipped: randomLook(), lastSeen: Math.round(Date.now() / 1000 - Math.random() * 3 * 86400) }
}
const validName = (n: string) => /^[A-Za-z0-9_]{1,16}$/.test(n)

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
  /** The test profile or test friends changed: redraw everything that shows them. */
  fakeChanged: () => void
  /** Accounts paused for tampering (admins only). */
  paused: () => Promise<Array<{ name: string; reason: string; at: number }>>
  unpause: (player: string) => Promise<string>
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
      <h3 class="title-sm">Paused accounts</h3>
      <div id="dev-paused"><p class="muted small">Loading…</p></div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Test profile</h3>
      ${fake.profile
        ? `<p class="muted small">Playing as <b>${esc(fake.profile.name)}</b>, with every item unlocked. Equip anything in the Wardrobe and open any door. Nothing is sent to the server, and Play is off until you stop.</p>
           <div class="row gap wrap"><button class="btn-ghost" id="dev-fake-look">Random look</button><button class="btn-ghost" id="dev-fake-doors">Close all doors</button><button class="btn-primary" id="dev-fake-stop">Stop test profile</button></div>`
        : `<p class="muted small">Try capes, hats and cards on a made-up player, without touching your real items.</p>
           <label class="field"><span>Name</span><input class="input" id="dev-fake-name" value="TestPlayer" maxlength="16" spellcheck="false"></label>
           <div class="row gap"><button class="btn-primary" id="dev-fake-start">Start test profile</button></div>`}
    </section>
    <section class="set-group">
      <h3 class="title-sm">Test friends</h3>
      <p class="muted small">Made-up players for the Friends tab and the tree. Each gets a random outfit.</p>
      <div class="dev-row">
        <label class="field"><span>Name</span><input class="input" id="dev-friend-name" placeholder="Random" maxlength="16" spellcheck="false"></label>
        <label class="check dev-online"><input type="checkbox" id="dev-friend-online" checked><span>Online</span></label>
      </div>
      <div class="row gap wrap"><button class="btn-primary" id="dev-friend-add">Add friend</button><button class="btn-ghost" id="dev-friend-five">Add 5</button>${fake.friends.length ? '<button class="btn-ghost" id="dev-friend-clear">Remove all</button>' : ''}</div>
      ${fake.friends.length ? `<ul class="dev-friends">${fake.friends.map((f, i) => `<li>
        <span class="dev-friend-name">${esc(f.name)}</span>
        <label class="check"><input type="checkbox" data-fonline="${i}" ${f.online ? 'checked' : ''}><span>Online</span></label>
        <button class="btn-ghost sm" data-flook="${i}">New look</button>
        <button class="icon-btn sm" data-fdel="${i}" aria-label="Remove ${esc(f.name)}"><svg><use href="#i-x"/></svg></button>
      </li>`).join('')}</ul>` : ''}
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
  // paused accounts
  const pausedBox = $('dev-paused')
  ctx.paused().then((list) => {
    pausedBox.innerHTML = list.length
      ? `<ul class="dev-friends">${list.map((p) => `<li>
          <span class="dev-friend-name">${esc(p.name)}</span>
          <span class="muted small dev-reason">${esc(p.reason)}${p.at ? `, ${esc(new Date(p.at * 1000).toLocaleString())}` : ''}</span>
          <button class="btn-primary sm" data-unpause="${esc(p.name)}">Unpause</button>
        </li>`).join('')}</ul>`
      : '<p class="muted small">Nobody is paused.</p>'
    pausedBox.querySelectorAll<HTMLButtonElement>('[data-unpause]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const msg = await ctx.unpause(b.dataset.unpause!)
        renderDev(ctx)
        return msg
      })
    })
  }).catch((e) => (pausedBox.innerHTML = `<p class="muted small">${esc(e instanceof Error ? e.message : String(e))}</p>`))

  // test profile
  const changed = () => {
    saveFake()
    ctx.fakeChanged()
    renderDev(ctx)
  }
  const on = (id: string, fn: () => void) => {
    const el = document.getElementById(id) as HTMLButtonElement | null
    if (el) el.onclick = fn
  }
  on('dev-fake-start', () => {
    const name = $<HTMLInputElement>('dev-fake-name').value.trim() || 'TestPlayer'
    if (!validName(name)) return ctx.toast('Names use letters, numbers and _ (up to 16).')
    fake.profile = { name, equipped: randomLook(), doors: {} }
    changed()
  })
  on('dev-fake-stop', () => {
    fake.profile = null
    changed()
  })
  on('dev-fake-look', () => {
    if (fake.profile) fake.profile.equipped = randomLook()
    changed()
  })
  on('dev-fake-doors', () => {
    if (fake.profile) fake.profile.doors = {}
    changed()
  })

  // test friends
  on('dev-friend-add', () => {
    const name = $<HTMLInputElement>('dev-friend-name').value.trim()
    if (name && !validName(name)) return ctx.toast('Names use letters, numbers and _ (up to 16).')
    if (name && fake.friends.some((f) => f.name.toLowerCase() === name.toLowerCase())) return ctx.toast(`${name} is already there.`)
    fake.friends.push(newFriend(name, $<HTMLInputElement>('dev-friend-online').checked))
    changed()
  })
  on('dev-friend-five', () => {
    for (let i = 0; i < 5; i++) fake.friends.push(newFriend())
    changed()
  })
  on('dev-friend-clear', () => {
    fake.friends = []
    changed()
  })
  host.querySelectorAll<HTMLInputElement>('[data-fonline]').forEach((el) => {
    el.onchange = () => {
      const f = fake.friends[Number(el.dataset.fonline)]
      f.online = el.checked
      if (!el.checked) f.lastSeen = Math.round(Date.now() / 1000)
      changed()
    }
  })
  host.querySelectorAll<HTMLButtonElement>('[data-flook]').forEach((b) => (b.onclick = () => {
    fake.friends[Number(b.dataset.flook)].equipped = randomLook()
    changed()
  }))
  host.querySelectorAll<HTMLButtonElement>('[data-fdel]').forEach((b) => (b.onclick = () => {
    fake.friends.splice(Number(b.dataset.fdel), 1)
    changed()
  }))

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
