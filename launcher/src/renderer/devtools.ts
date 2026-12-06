import { SLOTS, type Me, type PublicPlayer, type Rarity, type Slot, type UiConfig } from '../shared/config'
import { cos, itemById, L, rarityIndex } from './cosmetics'
import { $, esc } from './util'
import { CLICK_SOUNDS, clickSound, setClickSound, sfx } from './sfx'
import type { Activity } from './chat'

// ---------- test profiles and test friends ----------
// Test profiles are saved on this PC (looks and doors) and are real chat accounts with a Test tag.
// Test friends are only drawings for the Friends tab and the tree.

type Look = Partial<Record<Slot, string>>
export interface FakeProfile { name: string; equipped: Look; doors: Record<string, string>; created: number }
export interface FakeFriend { name: string; online: boolean; equipped: Look; lastSeen: number; status?: Activity; dnd?: boolean }
/** A test friend's status (older saves only had online yes/no). */
export const fakeStatus = (f: FakeFriend): { activity: Activity; dnd: boolean } =>
  ({ activity: f.status ?? (f.online ? 'launcher' : 'offline'), dnd: !!f.dnd && (f.status ?? (f.online ? 'launcher' : 'offline')) !== 'offline' })
const STATUS_NAMES: Record<Activity, string> = { offline: 'Offline', launcher: 'In McLauncher', minecraft: 'Minecraft open', lgs: 'Playing La Gran Serie' }

const PSKEY = 'ml.devProfiles'
const AKEY = 'ml.devActive'
const FKEY = 'ml.devFriends'
const read = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}
const loadProfiles = (): FakeProfile[] => {
  const list = read<FakeProfile[]>(PSKEY, [])
  // Before several profiles: one saved under ml.devProfile.
  const old = read<FakeProfile | null>('ml.devProfile', null)
  if (old && !list.some((p) => p.name.toLowerCase() === old.name.toLowerCase())) list.push({ ...old, created: Date.now() })
  localStorage.removeItem('ml.devProfile')
  return list
}
export const fake = {
  profiles: loadProfiles(),
  active: read<string | null>(AKEY, null),
  friends: read<FakeFriend[]>(FKEY, []),
  /** The test profile in use, or null when playing as the real account. */
  get profile(): FakeProfile | null {
    return this.profiles.find((p) => p.name === this.active) ?? null
  }
}
export function saveFake(): void {
  localStorage.setItem(PSKEY, JSON.stringify(fake.profiles))
  if (fake.profile) localStorage.setItem(AKEY, JSON.stringify(fake.active))
  else localStorage.removeItem(AKEY)
  localStorage.setItem(FKEY, JSON.stringify(fake.friends))
}
saveFake()

/** Looks for a test profile, in the same shape the server sends for players. */
export function testPlayer(p: FakeProfile): PublicPlayer & { test: true } {
  const ids = Object.values(p.equipped).filter((x): x is string => !!x)
  return { uuid: p.name, name: p.name, equipped: { ...p.equipped }, items: enabledItems().length, best: bestOf(ids), online: false, lastSeen: 0, test: true }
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

function bestOf(ids: string[]): Rarity | undefined {
  let best: Rarity | undefined
  for (const id of ids) {
    const it = itemById(id)
    if (it && (!best || rarityIndex(it.rarity) > rarityIndex(best))) best = it.rarity
  }
  return best
}

/** Test friends in the same shape the server sends. */
export function fakePlayers(): Array<PublicPlayer & { test: true }> {
  return fake.friends.map((f) => {
    const ids = Object.values(f.equipped).filter((x): x is string => !!x)
    return { uuid: f.name, name: f.name, equipped: { ...f.equipped }, items: ids.length, best: bestOf(ids), online: fakeStatus(f).activity !== 'offline', lastSeen: f.lastSeen, test: true }
  })
}

const NAMES = ['Snowdrift', 'PinePixel', 'FrostByte', 'CocoaMug', 'TinselTown', 'Mistletoad', 'Gingersnap', 'Hollyhock', 'Sleighbell', 'Icicle_', 'Yulelog', 'Nutcracker']
function freeName(): string {
  const taken = new Set(fake.friends.map((f) => f.name.toLowerCase()))
  const left = NAMES.filter((n) => !taken.has(n.toLowerCase()))
  return left.length ? left[Math.floor(Math.random() * left.length)] : `Tester${fake.friends.length + 1}`
}
function newFriend(name?: string, status?: Activity): FakeFriend {
  const all: Activity[] = ['offline', 'offline', 'launcher', 'minecraft', 'lgs']
  const st = status ?? all[Math.floor(Math.random() * all.length)]
  return { name: name || freeName(), online: st !== 'offline', status: st, dnd: st !== 'offline' && Math.random() < 0.2, equipped: randomLook(), lastSeen: Math.round(Date.now() / 1000 - Math.random() * 3 * 86400) }
}
const statusOptions = (cur: Activity) =>
  (Object.keys(STATUS_NAMES) as Activity[]).map((a) => `<option value="${a}" ${a === cur ? 'selected' : ''}>${STATUS_NAMES[a]}</option>`).join('')
const validName = (n: string) => /^[A-Za-z0-9_]{1,16}$/.test(n)
const PROFILE_NAMES = ['TestElf', 'TestReindeer', 'TestSnowman', 'TestPenguin', 'TestCookie', 'TestStar']
function freeProfileName(): string {
  const taken = new Set(fake.profiles.map((p) => p.name.toLowerCase()))
  return PROFILE_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Tester${fake.profiles.length + 1}`
}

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
export const TABS = ['home', 'advent', 'wardrobe', 'friends', 'teams', 'shots', 'mods', 'log']
export const DEFAULT_UI: UiConfig = { hide: [], tabs: [...TABS] }

const KEY = 'ml.devUi'

/** Clean up a config from content.json or localStorage. */
export function normalizeUi(raw: Partial<UiConfig> | undefined): UiConfig {
  const hide = (raw?.hide ?? []).filter((h) => ELEMENTS.some((e) => e.id === h))
  const tabs = (raw?.tabs ?? TABS).filter((t, i, a) => TABS.includes(t) && a.indexOf(t) === i)
  return { hide, tabs: tabs.length ? tabs : [...TABS] }
}

/** Tabs McLauncher had before saved settings remembered which tabs they knew (0.4.9 added teams and shots). */
const OLD_TABS = ['home', 'advent', 'wardrobe', 'friends', 'mods', 'log']

/**
 * The UI settings saved on this PC. A tab added to McLauncher after they were saved shows up too (in its usual
 * place): the saved list only hides tabs that existed when it was made.
 */
export function localUi(): Partial<UiConfig> | undefined {
  let saved: (Partial<UiConfig> & { known?: string[] }) | undefined
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined } catch { return undefined }
  if (!saved?.tabs) return saved
  const known = saved.known ?? OLD_TABS
  const tabs = [...saved.tabs]
  for (const t of TABS) {
    if (known.includes(t) || tabs.includes(t)) continue
    // After the closest tab that comes before it in TABS, or first.
    const before = TABS.slice(0, TABS.indexOf(t)).reverse().find((b) => tabs.includes(b))
    tabs.splice(before ? tabs.indexOf(before) + 1 : 0, 0, t)
  }
  return { hide: saved.hide, tabs }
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
  /** Make a test profile a chat account (others can see and message it). */
  createTest: (name: string) => Promise<void>
  /** Remove a test profile from the chat. */
  deleteTest: (name: string) => Promise<void>
  /** Accounts paused for tampering (admins only). */
  paused: () => Promise<Array<{ name: string; reason: string; at: number }>>
  unpause: (player: string) => Promise<string>
  /** TEMPORARY server console (TickHosting test server). Only works on a PC with the panel API key. */
  server: {
    available: () => Promise<boolean>
    status: () => Promise<ServerConsole>
    send: (cmd: string) => Promise<ServerConsole>
    power: (signal: 'start' | 'restart' | 'stop') => Promise<ServerConsole>
  }
}
interface ServerConsole { ok: boolean; error?: string; state?: string; lines?: string[] }
let consoleLines: string[] = []
let consoleState = ''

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
    <section class="set-group" id="dev-console" hidden>
      <h3 class="title-sm">Server console (temporary)</h3>
      <p class="muted small">Runs commands on the test server as the console. Only works on this PC. <span id="dev-console-state">${esc(consoleState)}</span></p>
      <pre class="dev-console-out" id="dev-console-out" tabindex="0">${esc(consoleLines.join('\n'))}</pre>
      <form class="dev-console-form" id="dev-console-form">
        <input class="input" id="dev-console-cmd" placeholder="op ${esc(ctx.me())}" spellcheck="false" autocomplete="off">
        <button class="btn-primary" type="submit">Run</button>
      </form>
      <div class="row gap wrap"><button class="btn-ghost" id="dev-console-op">Op me</button><button class="btn-ghost" id="dev-console-refresh">Refresh log</button><button class="btn-ghost" id="dev-console-start">Start</button><button class="btn-ghost" id="dev-console-restart">Restart</button></div>
    </section>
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
      <h3 class="title-sm">Test profiles</h3>
      <p class="muted small">Made-up players you can switch to. Each one is a real chat account with a <span class="tag-test">Test</span> tag: it posts, sends and gets private messages, and shows up for everyone in Friends. Looks and doors are saved on this PC, every item is unlocked, and Play is off while you use one.</p>
      ${fake.profile
        ? `<p class="small">Using <b>${esc(fake.profile.name)}</b> <span class="tag-test">Test</span></p>
           <div class="row gap wrap"><button class="btn-ghost" id="dev-fake-look">Random look</button><button class="btn-ghost" id="dev-fake-doors">Close all doors</button><button class="btn-primary" id="dev-fake-stop">Back to ${esc(ctx.me())}</button></div>`
        : ''}
      ${fake.profiles.length ? `<ul class="dev-friends">${fake.profiles.map((p) => `<li>
        <span class="dev-friend-name">${esc(p.name)} <span class="tag-test">Test</span></span>
        ${p.name === fake.active ? '<span class="muted small">In use</span>' : `<button class="btn-ghost sm" data-puse="${esc(p.name)}">Use</button>`}
        <button class="icon-btn sm" data-pdel="${esc(p.name)}" aria-label="Delete ${esc(p.name)}"><svg><use href="#i-x"/></svg></button>
      </li>`).join('')}</ul>` : ''}
      <div class="dev-row">
        <label class="field"><span>New test profile</span><input class="input" id="dev-fake-name" placeholder="${esc(freeProfileName())}" maxlength="16" spellcheck="false"></label>
      </div>
      <div class="row gap wrap"><button class="btn-primary" id="dev-fake-start">Create and use</button><button class="btn-ghost" id="dev-fake-add">Create</button></div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Test friends</h3>
      <p class="muted small">Made-up players for the Friends tab and the tree. Each gets a random outfit.</p>
      <div class="dev-row">
        <label class="field"><span>Name</span><input class="input" id="dev-friend-name" placeholder="Random" maxlength="16" spellcheck="false"></label>
        <label class="field"><span>Status</span><select class="input" id="dev-friend-status">${statusOptions('launcher')}</select></label>
      </div>
      <div class="row gap wrap"><button class="btn-primary" id="dev-friend-add">Add friend</button><button class="btn-ghost" id="dev-friend-five">Add 5</button>${fake.friends.length ? '<button class="btn-ghost" id="dev-friend-clear">Remove all</button>' : ''}</div>
      ${fake.friends.length ? `<ul class="dev-friends">${fake.friends.map((f, i) => `<li>
        <span class="dev-friend-name">${esc(f.name)}</span>
        <select class="input sm" data-fstatus="${i}" aria-label="Status of ${esc(f.name)}">${statusOptions(fakeStatus(f).activity)}</select>
        <label class="check"><input type="checkbox" data-fdnd="${i}" ${f.dnd ? 'checked' : ''}><span>DND</span></label>
        <button class="btn-ghost sm" data-flook="${i}">New look</button>
        <button class="icon-btn sm" data-fdel="${i}" aria-label="Remove ${esc(f.name)}"><svg><use href="#i-x"/></svg></button>
      </li>`).join('')}</ul>` : ''}
    </section>
    <section class="set-group">
      <h3 class="title-sm">Secrets</h3>
      <p class="muted small">Shows the secret without giving the reward.</p>
      <div class="row gap wrap">${Object.keys(ctx.eggs).map((k) => `<button class="btn-ghost" data-egg="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    </section>
    <section class="set-group">
      <h3 class="title-sm">Click sound</h3>
      <p class="muted small">The sound every button and tab makes. Saved on this PC.</p>
      <div class="dev-sounds">${CLICK_SOUNDS.map((c) => `<label class="dev-sound${c.id === clickSound() ? ' on' : ''}"><input type="radio" name="dev-click" value="${c.id}" ${c.id === clickSound() ? 'checked' : ''}><b>${esc(c.name)}</b><small>${esc(c.hint)}</small></label>`).join('')}</div>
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

  // ---- TEMPORARY server console
  const out = $('dev-console-out')
  const showResult = (r: ServerConsole, okNote?: string) => {
    if (r.state) consoleState = `Server: ${r.state}.`
    if (r.lines) consoleLines = r.lines
    if (!r.ok) consoleState = r.error ?? 'Failed.'
    else if (okNote) consoleState = okNote + (r.state ? ` Server: ${r.state}.` : '')
    $('dev-console-state').textContent = consoleState
    out.textContent = consoleLines.join('\n')
    out.scrollTop = out.scrollHeight
  }
  const run = async (btn: HTMLButtonElement | null, fn: () => Promise<ServerConsole>, okNote?: string) => {
    if (btn) btn.disabled = true
    try { showResult(await fn(), okNote) } finally { if (btn) btn.disabled = false }
  }
  void ctx.server.available().then((yes) => {
    if (!yes) return
    $('dev-console').hidden = false
    out.scrollTop = out.scrollHeight
    if (!consoleLines.length) void run(null, ctx.server.status)
  })
  const cmdBox = $<HTMLInputElement>('dev-console-cmd')
  $<HTMLFormElement>('dev-console-form').onsubmit = (e) => {
    e.preventDefault()
    const cmd = cmdBox.value.trim()
    if (!cmd) return
    void run(e.submitter as HTMLButtonElement, () => ctx.server.send(cmd), `Ran: ${cmd}.`).then(() => { cmdBox.value = ''; cmdBox.focus() })
  }
  $<HTMLButtonElement>('dev-console-op').onclick = (e) => void run(e.currentTarget as HTMLButtonElement, () => ctx.server.send(`op ${ctx.me()}`), `Ran: op ${ctx.me()}.`)
  $<HTMLButtonElement>('dev-console-refresh').onclick = (e) => void run(e.currentTarget as HTMLButtonElement, ctx.server.status)
  $<HTMLButtonElement>('dev-console-start').onclick = (e) => void run(e.currentTarget as HTMLButtonElement, () => ctx.server.power('start'), 'Starting.')
  $<HTMLButtonElement>('dev-console-restart').onclick = (e) => void run(e.currentTarget as HTMLButtonElement, () => ctx.server.power('restart'), 'Restarting.')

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
  const create = async (btn: HTMLButtonElement, use: boolean) => {
    const name = $<HTMLInputElement>('dev-fake-name').value.trim() || freeProfileName()
    if (!validName(name)) return ctx.toast('Names use letters, numbers and _ (up to 16).')
    if (name.toLowerCase() === ctx.me().toLowerCase()) return ctx.toast('Pick a name that isn’t your real one.')
    if (fake.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) return ctx.toast(`${name} is already there.`)
    btn.disabled = true
    try {
      await ctx.createTest(name)
    } catch (e) {
      btn.disabled = false
      return ctx.toast(`Couldn’t add ${name} to the chat: ${e instanceof Error ? e.message : String(e)}`)
    }
    fake.profiles.push({ name, equipped: randomLook(), doors: {}, created: Date.now() })
    if (use) fake.active = name
    changed()
    ctx.toast(use ? `You are now ${name}.` : `${name} is ready.`)
  }
  on('dev-fake-start', () => void create($<HTMLButtonElement>('dev-fake-start'), true))
  on('dev-fake-add', () => void create($<HTMLButtonElement>('dev-fake-add'), false))
  on('dev-fake-stop', () => {
    fake.active = null
    changed()
  })
  host.querySelectorAll<HTMLButtonElement>('[data-puse]').forEach((b) => (b.onclick = () => {
    fake.active = b.dataset.puse!
    changed()
  }))
  host.querySelectorAll<HTMLButtonElement>('[data-pdel]').forEach((b) => (b.onclick = async () => {
    const name = b.dataset.pdel!
    if (!confirm(`Delete ${name}? Their private messages are deleted too. This can’t be undone.`)) return
    b.disabled = true
    try {
      await ctx.deleteTest(name)
    } catch (e) {
      b.disabled = false
      return ctx.toast(`Couldn’t delete ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
    fake.profiles = fake.profiles.filter((p) => p.name !== name)
    if (fake.active === name) fake.active = null
    changed()
  }))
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
    fake.friends.push(newFriend(name, $<HTMLSelectElement>('dev-friend-status').value as Activity))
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
  host.querySelectorAll<HTMLSelectElement>('[data-fstatus]').forEach((el) => {
    el.onchange = () => {
      const f = fake.friends[Number(el.dataset.fstatus)]
      f.status = el.value as Activity
      f.online = f.status !== 'offline'
      if (!f.online) f.lastSeen = Math.round(Date.now() / 1000)
      changed()
    }
  })
  host.querySelectorAll<HTMLInputElement>('[data-fdnd]').forEach((el) => {
    el.onchange = () => {
      fake.friends[Number(el.dataset.fdnd)].dnd = el.checked
      changed()
    }
  })
  host.querySelectorAll<HTMLInputElement>('input[name=dev-click]').forEach((el) => {
    el.onchange = () => {
      setClickSound(el.value)
      host.querySelectorAll('.dev-sound').forEach((l) => l.classList.toggle('on', l.contains(el)))
      sfx.click()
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
  localStorage.setItem(KEY, JSON.stringify({ ...cfg, known: TABS }))
}
