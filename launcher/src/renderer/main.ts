import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/nunito'
import '@fontsource/press-start-2p'
import './styles/tokens.css'
import './styles/scene.css'
import './styles/app.css'
import './styles/cases.css'
import './styles/chat.css'
import type { Api } from '../preload'
import type {
  Account, Catalog, Content, LaunchStep, Me, ModEntry, OpenResult, PublicPlayer, Result, ServerStatus, Settings, Slot, Track, UiConfig
} from '../shared/config'
import { $, esc, head } from './util'
import { setLang, t } from './i18n'
import { configureSfx, sfx } from './sfx'
import { Music } from './music'
import { mountLogo } from './logo'
import { mountBlockIcon } from './blockIcon'
import { buildScene } from './scene/scene'
import { buildLights } from './scene/lights'
import { buildFrost } from './scene/frost'
import { setFriendOrnaments } from './scene/tree'
import { hideSkin, pauseSkin, setHomeLook, showSkin, type Look } from './skin'
import { caseById, caseForDoor, cardHtml, cos, doors, gradientText, itemById, L, media, myCard, today, type CardData } from './cosmetics'
import { renderAdvent, type AdventCtx } from './advent'
import { renderWardrobe, wardrobeVisible, type WardrobeCtx } from './wardrobe'
import { playCase, rollLocal } from './caseOpen'
import { applyUi, DEFAULT_UI, fake, fakeMe, fakePlayers, fakeStatus, isDev, localUi, normalizeUi, renderDev, saveFake, saveLocalUi, testPlayer, type DevCtx } from './devtools'
import { initSecrets, previewSecret, renderSecretCount, showDriller, showLumen, showMoon, tabPressed } from './secrets'
import {
  acceptFriend, addFriend, chatPlayers, chatShown, createTestProfile, deleteTestProfile, friendLists, isDnd, myProfile, openDm, removeFriend,
  logWatchdog, openChannel, renderChat, sendDm, setActivity, setChatAccount, setDnd, statusOf, statusText, testTag, type Activity, type ChatCtx, type FriendRow, type RailDm
} from './chat'
import { initTeams, loadTeams, renderTeams, teamPlayersChanged } from './teams'
import { initShots, loadShots } from './shots'

declare global { interface Window { ml: Api } }
const ml = window.ml

let account: Account | null = null
let content: Content
let settings: Settings
let status: ServerStatus | null = null
let christmas = ''
let mcVersion = ''
let gameState: 'idle' | 'busy' | 'running' = 'idle'
type UpdateState =
  | { state: 'checking' | 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready' | 'failed'; version: string }
let update: UpdateState = { state: 'none' }
let lastStep = ''
let uiDefaults: UiConfig = DEFAULT_UI
let uiCfg: UiConfig = DEFAULT_UI

// ---------- scene ----------
const app = $('app')
const view = $('view')
const scene = buildScene($('scene'))
buildLights($('lights'))
buildFrost($('frost'))
mountLogo($('logo'))
mountLogo($('login-logo'), false)
mountBlockIcon($('server-icon'))
const music = new Music()

// ---------- small helpers ----------
const show = (id: string, on: boolean) => ($(id).hidden = !on)
function fillRange(input: HTMLInputElement): void {
  const min = Number(input.min || 0)
  const max = Number(input.max || 1)
  input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`)
}
let toastTimer = 0
function toast(text: string, action?: { label: string; run: () => void }): void {
  const el = $('toast')
  el.innerHTML = `<span>${esc(text)}</span>`
  if (action) {
    const b = document.createElement('button')
    b.className = 'btn-primary'
    b.textContent = action.label
    b.onclick = action.run
    el.appendChild(b)
  }
  el.hidden = false
  el.classList.toggle('has-action', !!action)
  clearTimeout(toastTimer)
  // A toast with a button stays longer, but never forever (and a page change clears it).
  toastTimer = window.setTimeout(() => (el.hidden = true), action ? 9000 : 3200)
}
const hideActionToast = () => {
  const el = $('toast')
  if (!el.hidden && el.classList.contains('has-action')) el.hidden = true
}

// ---------- click sound (only on click, never on hover; one sound per press) ----------
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b || b.disabled) return
  sfx.buttonClick(e.timeStamp)
})

// ---------- window ----------
$('btn-min').onclick = () => ml.minimize()
$('btn-max').onclick = () => ml.maximize()
$('btn-close').onclick = () => ml.close()

// ---------- tabs ----------
const allTabs = () => [...document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]')]
const visibleTabs = () => allTabs().filter((tab) => !tab.hidden)
function openPage(page: string): void {
  allTabs().forEach((tab) => {
    const on = tab.dataset.page === page
    tab.setAttribute('aria-selected', String(on))
    tab.tabIndex = on ? 0 : -1
  })
  document.querySelectorAll<HTMLElement>('.page').forEach((p) => (p.hidden = p.id !== `page-${page}`))
  view.dataset.page = page
  pauseSkin(page !== 'home')
  wardrobeVisible(page === 'wardrobe', wardrobeCtx)
  if (page === 'log') scrollLog()
  if (page === 'friends') refreshPlayers()
  if (page === 'teams') renderTeams()
  if (page === 'shots') void loadShots()
  $('btn-chat').setAttribute('aria-pressed', String(page === 'chat'))
  chatShown(page === 'chat')
  renderRailDms()
  hideActionToast()
}

// Every page except Play gets an X that goes back to Play.
document.querySelectorAll<HTMLElement>('.page-panel > .panel').forEach((panel) => {
  const b = document.createElement('button')
  b.className = 'panel-close'
  b.dataset.i18nLabel = 'page.close'
  b.innerHTML = '<svg><use href="#i-x"/></svg>'
  b.onclick = () => {
    sfx.tab()
    openPage('home')
  }
  panel.prepend(b)
})

// ---------- chat (left rail) ----------
const chatCtx: ChatCtx = {
  isOpen: () => view.dataset.page === 'chat',
  badge: (dmCount, channels) => {
    const b = $('chat-badge')
    b.hidden = !dmCount && !channels
    b.textContent = dmCount ? (dmCount > 9 ? '9+' : String(dmCount)) : ''
    b.classList.toggle('dot', !dmCount)
  },
  players: () => { renderFriends(); teamPlayersChanged() },
  teams: () => void loadTeams(),
  notify: (kind, title, body, open) => popup(kind, title, body, open),
  restart: (at) => { restartAt = at; renderRestart() },
  dmIn: (from, body) => { if (gameState === 'running') void ml.linkPush({ from: from.id, name: from.name, body }) },
  dms: (list) => {
    railDms = list
    renderRailDms()
  },
  friendRequest: (from) => {
    if (!isDnd()) sfx.ping()
    toast(t('friends.newRequest', { name: from.name }), {
      label: t('friends.accept'),
      run: async () => {
        $('toast').hidden = true
        try { await acceptFriend(from.id) } catch (e) { toast((e as Error).message) }
      }
    })
  }
}
// ---------- Windows pop-ups (only while McLauncher isn't the window in front) ----------
const popupActions = new Map<string, () => void>()
let popupN = 0
async function popup(kind: string, title: string, body: string, open?: () => void): Promise<void> {
  if (!settings?.notify || (await ml.isFocused())) return
  const tag = `${kind}:${++popupN}`
  if (open) popupActions.set(tag, open)
  if (popupActions.size > 30) popupActions.delete(popupActions.keys().next().value!)
  void ml.notify({ title, body, tag })
}
ml.onNotifyClick((tag: string) => {
  const run = popupActions.get(tag)
  if (run) run()
})
document.addEventListener('ml:open-page', (e) => openPage((e as CustomEvent<string>).detail))

// ---------- restart countdown (set in the game with /mclauncher restart) ----------
let restartAt = 0
let restartTold = 0
function restartLeft(): string {
  const s = Math.ceil((restartAt - Date.now()) / 1000)
  if (s <= 0) return t('restart.now')
  return s > 60 ? t('restart.min', { n: Math.ceil(s / 60) }) : t('restart.sec', { n: s })
}
function renderRestart(): void {
  const on = restartAt > Date.now() - 120_000
  const banner = $('restart-banner')
  banner.hidden = !on
  if (!on) return
  $('restart-text').textContent = t('restart.banner', { left: restartLeft() })
  banner.classList.toggle('last', restartAt - Date.now() <= 60_000)
  if (restartTold !== restartAt && restartAt > Date.now()) {
    restartTold = restartAt
    void popup('restart', t('restart.popupTitle'), t('restart.banner', { left: restartLeft() }), () => openPage('home'))
  }
}
setInterval(() => { if (restartAt) renderRestart() }, 1000)

/** Open private chats as heads under the chat button. A click opens that chat. */
let railDms: RailDm[] = []
function renderRailDms(): void {
  const box = $('rail-dms')
  const onChat = view.dataset.page === 'chat'
  box.innerHTML = railDms.map((d) => `<button class="rail-dm" data-dm="${esc(d.id)}" aria-pressed="${onChat && d.on}" title="${esc(d.name)}" aria-label="${esc(d.name)}">
    <img src="${d.head}" alt="" />${d.dot}${d.unread ? `<span class="rail-pill">${d.unread > 9 ? '9+' : d.unread}</span>` : ''}</button>`).join('')
  box.querySelectorAll<HTMLButtonElement>('[data-dm]').forEach((b) => (b.onclick = async () => {
    if (view.dataset.page !== 'chat') sfx.tab()
    await openDm(b.dataset.dm!)
    openPage('chat')
  }))
}

/** Close whatever is open (drawers, your card, the crash box) and go back to Play. */
function goHome(): void {
  if (document.querySelector('.case-overlay')) return
  closeSettings()
  closeDev()
  toggleProfile(false)
  show('crash', false)
  openPage('home')
}
/** The La Gran Serie button. */
$('btn-home').onclick = () => {
  if (view.dataset.page !== 'home') sfx.tab()
  goHome()
}

$('btn-chat').onclick = () => {
  if (view.dataset.page !== 'chat') sfx.tab()
  openPage('chat')
}
addEventListener('focus', () => { if (view.dataset.page === 'chat') chatShown(true) })
allTabs().forEach((tab) => {
  tab.onclick = () => {
    if (tab.getAttribute('aria-selected') !== 'true') sfx.tab()
    openPage(tab.dataset.page!)
    tabPressed(tab.dataset.page!)
  }
  tab.onkeydown = (e) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    const tabs = visibleTabs()
    const next = tabs[(tabs.indexOf(tab) + dir + tabs.length) % tabs.length]
    next.focus()
    next.click()
  }
})

// ---------- account ----------
/** The test profile in use, only for the dev account. */
const testing = () => (isDev(account?.name) ? fake.profile : null)
/** Who the launcher shows: the signed-in account, or one of YesDrip's test profiles from the dev tools. */
const who = (): Account | null => {
  const tp = testing()
  return account && tp ? { ...account, name: tp.name, uuid: tp.name } : account
}
const syncChat = () => void setChatAccount(account, chatCtx, testing()?.name ?? null)

function renderIdentity(): void {
  const a = who()
  $('profile-name').innerHTML = a ? esc(a.name) + testTag({ test: !!testing() }) : esc(t('account.none'))
  const img = $<HTMLImageElement>('profile-head')
  img.hidden = !a
  if (a) img.src = head(a.uuid, 40)
}

function showAccount(a: Account | null): void {
  if (a?.uuid !== account?.uuid) {
    cos.me = null
    cos.meError = ''
  }
  account = a
  show('login', !a)
  renderIdentity()
  $('btn-switch').hidden = !a
  $('btn-dev').hidden = !isDev(a?.name)
  if (a) showSkin(scene.playerSlot, a.skin, a.slim)
  else hideSkin(scene.playerSlot)
  if (view.dataset.page === 'wardrobe') wardrobeVisible(true, wardrobeCtx)
  renderPlay()
  renderCosmetics()
  refreshMe()
  syncChat()
}

$('btn-login').onclick = async () => {
  $('login-error').textContent = ''
  const btn = $<HTMLButtonElement>('btn-login')
  btn.disabled = true
  const res = await ml.login()
  btn.disabled = false
  if (res.ok) {
    sfx.jingle()
    showAccount(res.account)
  } else {
    sfx.error()
    $('login-error').textContent = res.error
  }
}
async function signOut(): Promise<void> {
  await ml.logout()
  closeSettings()
  closeDev()
  showAccount(null)
}
$('btn-switch').onclick = (e) => {
  e.stopPropagation()
  signOut()
}
$('btn-logout').onclick = signOut

// ---------- cases, items and cards (McLauncherGuard API) ----------
const look = (): Look => {
  const cape = itemById(cos.me?.equipped.cape)
  const hat = itemById(cos.me?.equipped.hat)
  return { cape: cape?.texture ? media(cape.texture) : null, hat: hat?.model ? media(hat.model) : null }
}

async function refreshMe(): Promise<void> {
  if (!account) {
    renderCosmetics()
    return
  }
  if (testing()) {
    cos.me = fakeMe(today())
    cos.meError = ''
    renderCosmetics()
    return
  }
  const who = account.uuid
  const r: Result<Me> = await ml.me()
  if (account?.uuid !== who) return
  if (r.ok) {
    cos.me = r.data
    cos.meError = ''
    cos.today = r.data.today
  } else {
    cos.meError = r.error
  }
  renderCosmetics()
}

async function refreshCatalog(): Promise<void> {
  const c: Catalog | null = await ml.catalog()
  if (c) cos.catalog = c
  const p: Result<{ today: string; firstDoor: string; lastDoor: string }> = await ml.apiPing()
  if (p.ok) {
    cos.today = p.data.today
    cos.firstDoor = p.data.firstDoor
    cos.lastDoor = p.data.lastDoor
  }
}

async function refreshPlayers(): Promise<void> {
  const r: Result<PublicPlayer[]> = await ml.players()
  cos.playersOk = r.ok
  if (r.ok) cos.players = r.data
  renderFriends()
}

async function equip(slot: Slot, item: string | null): Promise<void> {
  const tp = testing()
  if (tp) {
    if (item) tp.equipped[slot] = item
    else delete tp.equipped[slot]
    saveFake()
    cos.me = fakeMe(today())
    sfx.jingle()
    toast(item ? t('wardrobe.saved') : t('wardrobe.removed'))
    renderCosmetics()
    return
  }
  const r: Result<Record<string, string>> = await ml.equip(slot, item)
  if (!r.ok) {
    sfx.error()
    toast(r.error)
    return
  }
  if (cos.me) cos.me.equipped = r.data
  sfx.jingle()
  toast(item ? t('wardrobe.saved') : t('wardrobe.removed'))
  renderCosmetics()
}

async function openCase(req: { door: string } | { bonus: string }): Promise<void> {
  const tp = testing()
  if (tp) {
    // Test profile: roll on this PC with the case's odds, nothing reaches the server.
    if (!('door' in req)) return
    const c = caseForDoor(req.door)
    const it = c && rollLocal(c.id)
    if (!c || !it) return
    tp.doors[req.door] = it.id
    saveFake()
    await playCase({ caseId: c.id, item: it.id, duplicate: false, canEquip: true, onEquip: (x) => equip(x.type, x.id) })
    await refreshMe()
    return
  }
  const r: Result<OpenResult> = await ml.openCase(req)
  if (!r.ok) {
    sfx.error()
    toast(r.error)
    return
  }
  await playCase({
    caseId: r.data.case,
    item: r.data.item,
    duplicate: r.data.duplicate,
    canEquip: true,
    onEquip: (it) => equip(it.type, it.id)
  })
  await refreshMe()
}

const adventCtx: AdventCtx = {
  signedIn: () => !!account,
  event: (date) => (date.slice(5, 7) === '12' ? content?.advent.find((a) => a.day === Number(date.slice(8))) : undefined),
  open: openCase
}
const wardrobeCtx: WardrobeCtx = { account: who, equip, look, lookBase: media('') }

function renderProfile(): void {
  const nameEl = $('profile-name')
  nameEl.setAttribute('style', account ? gradientText(itemById(cos.me?.equipped.name)?.colors) : '')
  const a = who()
  if (!$('profile-pop').hidden && a) $('profile-pop-card').innerHTML = cardHtml(myCard(a.name, a.uuid))
}

function renderCosmetics(): void {
  if (!content) return
  renderPlay()
  renderAdvent(adventCtx)
  renderWardrobe(wardrobeCtx)
  renderToday()
  renderProfile()
  renderFriends()
  setHomeLook(look(), media(''))
}

// Your own card pops up from the profile in the play bar.
function toggleProfile(on: boolean = $('profile-pop').hidden === true): void {
  if (!account) return
  show('profile-pop', on)
  if (on) {
    const a = who()!
    $('profile-pop-card').innerHTML = cardHtml({ ...myCard(a.name, a.uuid), test: !!testing() })
    renderSwitcher()
    $('btn-pop-wardrobe').focus()
  }
}

/** YesDrip only: switch between the real account and the test profiles from the profile pop-up. */
function renderSwitcher(): void {
  const box = $('profile-pop-switch')
  box.hidden = !isDev(account?.name) || !fake.profiles.length
  if (box.hidden || !account) return
  const cur = testing()?.name ?? null
  const rows = [{ name: account.name, test: false, id: '' }, ...fake.profiles.map((p) => ({ name: p.name, test: true, id: p.name }))]
  box.innerHTML = `<p class="pop-switch-title">${esc(t('account.switchTo'))}</p>` + rows.map((r) => `
    <button class="pop-switch-row${(r.id || null) === cur ? ' on' : ''}" data-as="${esc(r.id)}" ${(r.id || null) === cur ? 'aria-current="true"' : ''}>
      <img src="${head(r.test ? r.name : account!.uuid, 24)}" alt="" width="24" height="24"><span>${esc(r.name)}${testTag(r)}</span></button>`).join('')
  box.querySelectorAll<HTMLButtonElement>('[data-as]').forEach((b) => (b.onclick = () => {
    const next = b.dataset.as || null
    if (next === cur) return
    fake.active = next
    saveFake()
    sfx.tab()
    devCtx.fakeChanged()
    toast(t('account.nowAs', { name: next ?? account!.name }))
  }))
}
$('profile').onclick = () => toggleProfile()
$('profile').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    toggleProfile()
  }
}
$('btn-pop-wardrobe').onclick = () => {
  toggleProfile(false)
  openPage('wardrobe')
}
document.addEventListener('pointerdown', (e) => {
  if (!$('profile-pop').hidden && !(e.target as Element).closest('#profile-pop, #profile')) toggleProfile(false)
})

// ---------- home ----------
function renderCountdown(): void {
  const days = Math.ceil((new Date(christmas).getTime() - Date.now()) / 86_400_000)
  $('countdown').textContent =
    days > 1 ? t('count.days', { n: days }) : days === 1 ? t('count.one') : days === 0 ? t('count.today') : t('count.after')
}

function renderToday(): void {
  const date = today()
  const ev = adventCtx.event(date)
  const c = caseForDoor(date)
  const waiting = c && cos.me && !cos.me.doors[date] && doors().includes(date)
  $('today-event').textContent = ev ? ev.title : waiting ? L(c.name) : t('today.none')
  $('today-detail').textContent = ev?.detail ?? (waiting ? t('advent.open') : content.news[0] ?? '')
}

/** Ten minutes before an advent event with a set time ("at" in content.json): a pop-up, once. */
function checkEventSoon(): void {
  if (!content) return
  for (const d of content.advent) {
    if (!d.at) continue
    const at = Date.parse(d.at)
    const left = at - Date.now()
    const key = `ml.eventTold.${d.at}`
    if (left > 0 && left <= 10 * 60_000 && !localStorage.getItem(key)) {
      localStorage.setItem(key, '1')
      void popup('event', t('notify.eventSoon', { name: d.title }), d.detail ?? t('notify.eventSoonBody'), () => openPage('advent'))
    }
  }
}

function renderStatus(): void {
  const el = $('status')
  el.classList.toggle('online', !!status?.online)
  el.classList.toggle('offline', !!status && !status.online)
  $('status-text').textContent = !status
    ? t('status.checking')
    : status.online
      ? `${t('status.online', { p: status.players, m: status.max })}  ·  ${t('status.ping', { ms: status.pingMs })}`
      : t('status.offline')
}

let wasOnline: boolean | null = null
async function refreshStatus(): Promise<void> {
  status = await ml.status()
  // The server just came up (after being seen off): worth a pop-up.
  if (status && wasOnline === false && status.online) void popup('server', t('notify.serverUp'), t('notify.serverUpBody', { name: $('hero-title').textContent ?? '' }), () => openPage('home'))
  if (status) wasOnline = status.online
  checkEventSoon()
  if (status?.online) logWatchdog(status.players)
  renderStatus()
  renderOrnaments()
  renderFriends()
}
function renderOrnaments(): void {
  const around = friendLists().friends.filter((r) => r.activity !== 'offline').map((r) => r.profile.name)
  const fakes = isDev(account?.name) ? fake.friends.filter((f) => fakeStatus(f).activity !== 'offline').map((f) => f.name) : []
  setFriendOrnaments([...around, ...fakes])
}

// ---------- friends ----------
// Real friends need a request and an accept (stored in the chat database). Status comes from everyone's
// launcher, and from the La Gran Serie server itself for who's playing there. YesDrip also sees test friends.
const RANK: Record<Activity, number> = { lgs: 0, minecraft: 1, launcher: 2, offline: 3 }
const plain = (u: string) => u.replace(/-/g, '').toLowerCase()

function friendCard(r: FriendRow): CardData & { lastSeen: number } {
  const look = cos.players.find((p) => plain(p.uuid) === plain(r.profile.mc_uuid))
  return {
    name: r.profile.name, uuid: r.profile.test ? r.profile.name : r.profile.mc_uuid, equipped: look?.equipped ?? {},
    items: look?.items, best: look?.best, lastSeen: Math.max(look?.lastSeen ?? 0, Date.parse(r.profile.last_seen) / 1000 || 0),
    test: r.profile.test, chatId: r.profile.id, removeId: r.profile.id, status: { activity: r.activity, dnd: r.dnd }
  }
}

function renderFriends(): void {
  if (!content) return
  const grid = $('friend-list')
  const lists = friendLists()
  const signedIn = !!myProfile()
  const cards = lists.friends.map(friendCard)
  if (isDev(account?.name)) {
    for (const p of fakePlayers()) {
      const f = fake.friends.find((x) => x.name === p.name)!
      cards.push({ ...p, status: fakeStatus(f) })
    }
  }
  cards.sort((a, b) => RANK[a.status!.activity] - RANK[b.status!.activity] || a.name.localeCompare(b.name))
  const around = cards.filter((c) => c.status!.activity !== 'offline').length
  const count = $('friends-count')
  count.hidden = !signedIn && !cards.length
  count.textContent = `(${around})`
  $('friends-sub').textContent = signedIn || cards.length ? t('friends.subN', { n: around, m: cards.length }) : t('friends.signIn')
  grid.innerHTML = cards.length
    ? cards.map((p) => cardHtml(p)).join('')
    : signedIn ? `<p class="muted friends-empty">${esc(t('friends.none'))}</p>` : ''
  grid.querySelectorAll<HTMLButtonElement>('[data-chat-id]').forEach((b) => (b.onclick = async () => {
    openPage('chat')
    if (!(await openDm(b.dataset.chatId!))) toast(t('friends.noChat'))
  }))
  // Unfriend takes two clicks.
  grid.querySelectorAll<HTMLButtonElement>('[data-unfriend]').forEach((b) => (b.onclick = async () => {
    if (!b.classList.contains('armed')) {
      grid.querySelectorAll('.armed').forEach((x) => x.classList.remove('armed'))
      b.classList.add('armed')
      b.title = t('friends.removeSure')
      return
    }
    try { await removeFriend(b.dataset.unfriend!) } catch (e) { toast((e as Error).message) }
  }))

  const req = $('friend-requests')
  req.hidden = !lists.incoming.length && !lists.outgoing.length
  req.innerHTML = req.hidden ? '' : `<h3 class="title-sm">${esc(t('friends.requests'))}</h3><ul class="req-list">${[
    ...lists.incoming.map((r) => reqRow(r, `<button class="btn-primary sm" data-accept="${esc(r.profile.id)}">${esc(t('friends.accept'))}</button>
      <button class="btn-ghost sm" data-decline="${esc(r.profile.id)}">${esc(t('friends.decline'))}</button>`)),
    ...lists.outgoing.map((r) => reqRow(r, `<span class="small muted">${esc(t('friends.sent'))}</span>
      <button class="btn-ghost sm" data-decline="${esc(r.profile.id)}">${esc(t('friends.cancel'))}</button>`))
  ].join('')}</ul>`
  req.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => (b.onclick = () => friendAction(b, () => acceptFriend(b.dataset.accept!))))
  req.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach((b) => (b.onclick = () => friendAction(b, () => removeFriend(b.dataset.decline!))))

  renderOrnaments()
  renderMyStatus()
}
const reqRow = (r: FriendRow, actions: string) => `<li class="req">
  <img src="${head(r.profile.test ? r.profile.name : r.profile.mc_uuid, 32)}" alt="" width="32" height="32">
  <span class="req-name">${esc(r.profile.name)}${testTag(r.profile)}</span><span class="req-actions">${actions}</span></li>`
async function friendAction(b: HTMLButtonElement, fn: () => Promise<void>): Promise<void> {
  b.disabled = true
  try { await fn() } catch (e) { toast((e as Error).message); b.disabled = false }
}

// Add friend: type a name; suggestions are everyone in McLauncher who isn't a friend yet.
function suggestions(q: string) {
  const lists = friendLists()
  const taken = new Set([...lists.friends, ...lists.incoming, ...lists.outgoing].map((r) => r.profile.id))
  const me = myProfile()?.id
  const query = q.trim().toLowerCase()
  return chatPlayers()
    .filter((p) => p.id !== me && !taken.has(p.id) && (!query || p.name.toLowerCase().includes(query)))
    .sort((a, b) => RANK[statusOf(a).activity] - RANK[statusOf(b).activity] || a.name.localeCompare(b.name))
    .slice(0, 6)
}
function renderSuggest(): void {
  const box = $('friend-suggest')
  const input = $<HTMLInputElement>('friend-q')
  const list = document.activeElement === input ? suggestions(input.value) : []
  box.hidden = !list.length
  box.innerHTML = list.map((p) => `<button type="button" class="suggest-row" data-suggest="${esc(p.name)}">
    <img src="${head(p.test ? p.name : p.mc_uuid, 24)}" alt="" width="24" height="24"><span>${esc(p.name)}${testTag(p)}</span></button>`).join('')
  box.querySelectorAll<HTMLButtonElement>('[data-suggest]').forEach((b) => (b.onpointerdown = (e) => {
    e.preventDefault()
    input.value = b.dataset.suggest!
    void sendRequest()
  }))
}
async function sendRequest(): Promise<void> {
  const input = $<HTMLInputElement>('friend-q')
  const note = $('friend-note')
  const name = input.value.trim()
  if (!name) return
  if (!myProfile()) { note.textContent = t('friends.signIn'); return }
  const p = chatPlayers().find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== myProfile()!.id)
  if (!p) { note.textContent = t('friends.notFound', { name }); sfx.error(); return }
  try {
    const r = await addFriend(p.id)
    note.textContent = r === 'accepted' ? t('friends.nowFriends', { name: p.name }) : r === 'already' ? t('friends.already') : t('friends.requestSent', { name: p.name })
    input.value = ''
    $('friend-suggest').hidden = true
    if (r !== 'already') sfx.success()
  } catch (e) {
    note.textContent = (e as Error).message
    sfx.error()
  }
}
$('friend-add').onsubmit = (e) => { e.preventDefault(); void sendRequest() }
$<HTMLInputElement>('friend-q').oninput = () => { $('friend-note').textContent = ''; renderSuggest() }
$<HTMLInputElement>('friend-q').onfocus = renderSuggest
$<HTMLInputElement>('friend-q').onblur = () => setTimeout(() => ($('friend-suggest').hidden = true), 100)

// Your own status: the dot on your head in the play bar, and do not disturb in the profile pop-up.
function renderMyStatus(): void {
  const me = myProfile()
  const dot = $('profile-dot')
  dot.hidden = !me
  if (!me) return
  const s = { activity: (gameState === 'running' ? 'minecraft' : 'launcher') as Activity, dnd: isDnd() }
  const shown = statusOf(me).activity === 'lgs' ? { ...s, activity: 'lgs' as Activity } : s
  dot.className = `st-dot st-${shown.dnd ? 'dnd' : shown.activity}`
  dot.title = statusText(shown)
  $<HTMLInputElement>('pop-dnd').checked = isDnd()
}
$<HTMLInputElement>('pop-dnd').onchange = (e) => {
  setDnd((e.target as HTMLInputElement).checked)
  renderMyStatus()
}

// ---------- mods (read only: what the locked modpack contains) ----------
async function renderMods(): Promise<void> {
  const res: { ok: boolean; version?: string; minecraft?: string; loader?: string; mods: ModEntry[] } = await ml.modpack()
  $('mods-sub').textContent =
    res.ok && res.version ? `${t('mods.version', { v: res.version })}. ${t('mods.game', { mc: res.minecraft ?? mcVersion, f: res.loader ?? '' })}` : t('mods.offline')
  $('mod-list').innerHTML = res.mods
    .map((m) => {
      const [cls, label] = m.ok === true ? ['ok', t('mods.match')] : m.ok === false ? ['bad', t('mods.changed')] : ['missing', t('mods.missing')]
      return `<li><span class="mod-name">${esc(m.name)}</span><span class="mod-ver">${esc(m.version)}</span><span class="chip ${cls}">${esc(label)}</span></li>`
    })
    .join('')
}
$('btn-verify').onclick = async () => {
  const btn = $<HTMLButtonElement>('btn-verify')
  const note = $('verify-note')
  btn.disabled = true
  note.textContent = t('mods.checking')
  const r: Result<{ removed: string[]; downloaded: string[]; packs: string[] }> = await ml.verifyModpack()
  btn.disabled = false
  if (r.ok) {
    const n = r.data.removed.length + r.data.downloaded.length + r.data.packs.length
    note.textContent = n ? t('mods.fixed', { n }) : t('mods.allGood')
    if (!n) sfx.success()
  } else {
    sfx.error()
    note.textContent = r.error
  }
  renderMods()
}

// ---------- game log ----------
const logLines: string[] = []
const logEl = $('log')
const errorsOnly = $<HTMLInputElement>('log-errors')
const isErr = (l: string) => /\b(error|exception|fatal|crash)/i.test(l)
function lineHtml(l: string): string {
  const cls = isErr(l) ? 'err' : /\bwarn/i.test(l) ? 'warn' : l.startsWith('[launcher]') ? 'ml' : ''
  return cls ? `<span class="${cls}">${esc(l)}</span>\n` : `${esc(l)}\n`
}
function renderLog(): void {
  const lines = errorsOnly.checked ? logLines.filter(isErr) : logLines
  logEl.innerHTML = lines.length ? lines.map(lineHtml).join('') : `<span class="ml">${esc(t('log.empty'))}</span>`
  scrollLog()
}
function scrollLog(): void { logEl.scrollTop = logEl.scrollHeight }
ml.onLog((line: string) => {
  if (!logLines.length) logEl.innerHTML = ''
  logLines.push(line)
  if (logLines.length > 3000) logLines.shift()
  if (errorsOnly.checked && !isErr(line)) return
  const near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40
  logEl.insertAdjacentHTML('beforeend', lineHtml(line))
  if (near) scrollLog()
})
errorsOnly.onchange = renderLog
$('btn-copy-log').onclick = async () => {
  await ml.copy(logLines.join('\n'))
  toast(t('log.copied'))
}
$('btn-logs-folder').onclick = () => ml.openLogs()

// ---------- play ----------
function renderPlay(): void {
  const btn = $<HTMLButtonElement>('btn-play')
  const needUpdate = gameState === 'idle' && (update.state === 'downloading' || update.state === 'ready' || update.state === 'failed')
  btn.classList.toggle('update', needUpdate)
  const u = update
  if (needUpdate && 'version' in u) {
    btn.classList.remove('busy', 'running', 'signin', 'blocked')
    const v = u.version
    btn.disabled = u.state === 'downloading'
    const note = $('play-note')
    note.classList.toggle('err', u.state === 'failed')
    if (u.state === 'downloading') {
      $('play-label').textContent = t('update.btnDownloading', { p: u.percent })
      $('play-fill').style.width = `${u.percent}%`
      note.textContent = t('update.noteDownloading', { v })
    } else {
      const ready = u.state === 'ready'
      $('play-label').textContent = t(ready ? 'update.btn' : 'update.btnFailed')
      $('play-fill').style.width = '0'
      note.textContent = t(ready ? 'update.noteReady' : 'update.noteFailed', { v })
    }
    return
  }
  btn.classList.toggle('busy', gameState === 'busy')
  btn.classList.toggle('running', gameState === 'running')
  btn.classList.toggle('signin', !account && gameState === 'idle')
  const test = !!(account && testing())
  const paused = !test && !!cos.me?.paused
  btn.disabled = gameState !== 'idle' || test || paused
  btn.classList.toggle('blocked', gameState === 'idle' && (test || paused))
  $('play-label').textContent =
    gameState === 'busy' ? lastStep || '…' : gameState === 'running' ? t('play.running') : test ? t('play.testing') : paused ? t('play.paused') : account ? t('play') : t('play.signin')
  if (gameState === 'idle' && (test || paused)) {
    $('play-fill').style.width = '0'
    $('play-note').classList.toggle('err', paused)
    $('play-note').textContent = test ? t('play.testingNote') : t('play.pausedNote', { reason: cos.me?.paused ?? '' })
  } else if (gameState === 'idle') {
    $('play-fill').style.width = '0'
    const note = $('play-note')
    if (!note.classList.contains('err')) note.textContent = t('play.version', { mc: mcVersion })
  }
}

ml.onStep((s: LaunchStep) => {
  lastStep = s.label
  if (s.state === 'warn' || s.state === 'fail') {
    $('play-note').textContent = s.label
    $('play-note').classList.toggle('err', s.state === 'fail')
  }
  renderPlay()
})
// The game's reply box (companion mod) sends DMs through McLauncher's chat sign-in.
ml.onLinkSend(async (req: { id: number; to: string; body: string }) => {
  const err = await sendDm(req.to, req.body)
  void ml.linkResult(req.id, err ? { ok: false, error: err } : { ok: true })
})
ml.onProgress((p: number) => ($('play-fill').style.width = `${Math.max(0, Math.min(100, p))}%`))
ml.onStarted(() => {
  gameState = 'running'
  setActivity('minecraft')
  sfx.success()
  music.pauseForGame()
  pauseSkin(true)
  $('play-note').textContent = t('play.ready', { name: account?.name ?? '' })
  renderPlay()
})
ml.onClosed((code: number | null) => {
  gameState = 'idle'
  setActivity('launcher')
  music.resumeFromGame()
  pauseSkin(view.dataset.page !== 'home')
  renderPlay()
  if (code !== 0 && code !== null) {
    sfx.error()
    $('crash-code').textContent = t('crash.code', { c: code })
    $('crash-error').textContent = logLines.filter(isErr).slice(-1)[0] ?? ''
    show('crash', true)
  }
})

$('btn-play').onclick = async () => {
  if (gameState !== 'idle') return
  if (update.state === 'ready' || update.state === 'failed') {
    sfx.click()
    await installUpdate()
    return
  }
  if (update.state === 'downloading') return
  if (!account) {
    sfx.click()
    show('login', true)
    return
  }
  sfx.play()
  gameState = 'busy'
  lastStep = ''
  $('play-note').classList.remove('err')
  $('play-note').textContent = t('play.version', { mc: mcVersion })
  renderPlay()
  const res: { ok: boolean; error?: string; paused?: boolean; update?: boolean } = await ml.launch()
  if (!res.ok && res.paused) refreshMe()
  if (!res.ok && res.update) {
    gameState = 'idle'
    renderPlay()
    return
  }
  if (!res.ok) {
    gameState = 'idle'
    sfx.error()
    $('play-note').textContent = `${t('launch.failed')}: ${res.error}`
    $('play-note').classList.add('err')
    renderPlay()
  }
}

// McLauncher closed the game because files changed while it ran. The server has paused the account.
ml.onTampered(() => {
  sfx.error()
  toast(t('guard.closed'))
  refreshMe()
})

$('btn-crash-close').onclick = () => show('crash', false)
$('btn-crash-log').onclick = () => {
  show('crash', false)
  openPage('log')
}

// ---------- music ----------
const musicVol = $<HTMLInputElement>('music-volume')
const musicVol2 = $<HTMLInputElement>('music-volume-2')
music.onChange = () => {
  const has = music.hasTracks
  $('music').classList.toggle('empty', !has)
  $('music-title').textContent = has ? music.title : t('music.none')
  const btn = $('btn-music')
  btn.classList.toggle('on', music.playing)
  btn.querySelector('use')!.setAttribute('href', music.playing ? '#i-pause' : '#i-note')
  const label = t(music.playing ? 'music.pause' : 'music.play')
  btn.setAttribute('aria-label', label)
  btn.title = label
}
$('btn-music').onclick = () => {
  settings.music = !music.playing
  music.toggle()
  $<HTMLInputElement>('music-on').checked = settings.music
  save()
}
$('btn-next').onclick = () => music.next()

// ---------- settings ----------
const weakPc = () => (navigator.hardwareConcurrency || 8) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4
let worldOn = false
let unmountWorld: (() => void) | null = null

async function applyGraphics(): Promise<void> {
  const fancy = settings.graphics === 'fancy' || (settings.graphics === 'auto' && !weakPc())
  scene.setFancy(fancy)
  app.classList.toggle('fast', !fancy)
  const want = fancy && settings.world3d && !uiCfg.hide.includes('village')
  if (want === worldOn) return
  worldOn = want
  if (want) {
    // The 3D village is optional: if it fails to load, the painted scene stays as it is.
    try {
      const { mountWorld } = await import('./scene/world3d')
      if (worldOn) unmountWorld = mountWorld(scene.worldSlot)
    } catch (e) {
      console.warn('3D village unavailable', e)
    }
  } else {
    unmountWorld?.()
    unmountWorld = null
  }
}

function applySettings(): void {
  setLang(settings.lang)
  renderChat()
  configureSfx(settings.sfx, settings.sfxVolume)
  music.setVolume(settings.musicVolume)
  applyGraphics()
  renderSettings()
}

function renderSettings(): void {
  const ram = $<HTMLInputElement>('ram')
  ram.value = String(settings.ramMb)
  $('ram-out').textContent = `${(settings.ramMb / 1024).toFixed(1)} GB`
  $<HTMLInputElement>('close-on-launch').checked = settings.closeOnLaunch
  $<HTMLInputElement>('set-tray').checked = settings.tray
  $<HTMLInputElement>('set-notify').checked = settings.notify
  $<HTMLInputElement>('set-prefetch').checked = settings.prefetch
  $<HTMLInputElement>('world3d').checked = settings.world3d
  $<HTMLInputElement>('sfx-on').checked = settings.sfx
  $<HTMLInputElement>('music-on').checked = settings.music
  $<HTMLInputElement>('sfx-volume').value = String(settings.sfxVolume)
  musicVol.value = musicVol2.value = String(settings.musicVolume)
  document.querySelectorAll<HTMLInputElement>('input[type=range]').forEach(fillRange)
  for (const [group, value] of [['graphics', settings.graphics], ['lang', settings.lang]] as const) {
    $(group).querySelectorAll<HTMLButtonElement>('[role=radio]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === value)))
  }
}

let saveTimer = 0
function save(): void {
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => ml.setSettings(settings), 250)
}

function bindSetting(id: string, read: (el: HTMLInputElement) => void, after?: () => void): void {
  const el = $<HTMLInputElement>(id)
  el.addEventListener('input', () => {
    read(el)
    if (el.type === 'range') fillRange(el)
    after?.()
    save()
  })
}
bindSetting('ram', (el) => (settings.ramMb = Number(el.value)), () => ($('ram-out').textContent = `${(settings.ramMb / 1024).toFixed(1)} GB`))
bindSetting('close-on-launch', (el) => (settings.closeOnLaunch = el.checked))
bindSetting('set-tray', (el) => (settings.tray = el.checked))
bindSetting('set-notify', (el) => (settings.notify = el.checked))
bindSetting('set-prefetch', (el) => (settings.prefetch = el.checked))
bindSetting('world3d', (el) => (settings.world3d = el.checked), applyGraphics)
bindSetting('sfx-on', (el) => (settings.sfx = el.checked), () => configureSfx(settings.sfx, settings.sfxVolume))
bindSetting('sfx-volume', (el) => (settings.sfxVolume = Number(el.value)), () => {
  configureSfx(settings.sfx, settings.sfxVolume)
  sfx.click()
})
bindSetting('music-on', (el) => (settings.music = el.checked), () => (settings.music ? music.start() : music.stop()))
for (const el of [musicVol, musicVol2]) {
  bindSetting(el.id, (x) => (settings.musicVolume = Number(x.value)), () => {
    music.setVolume(settings.musicVolume)
    musicVol.value = musicVol2.value = String(settings.musicVolume)
    fillRange(musicVol)
    fillRange(musicVol2)
  })
}
for (const group of ['graphics', 'lang'] as const) {
  $(group).querySelectorAll<HTMLButtonElement>('[role=radio]').forEach((b) => {
    b.onclick = () => {
      if (group === 'graphics') settings.graphics = b.dataset.value as Settings['graphics']
      else settings.lang = b.dataset.value as Settings['lang']
      applySettings()
      renderLocalized()
      save()
    }
  })
}

function openSettings(): void {
  closeDev()
  show('settings', true)
  $('btn-settings-done').focus()
}
function closeSettings(): void { show('settings', false) }
$('btn-settings').onclick = () => ($('settings').hidden ? openSettings() : closeSettings())
$('btn-settings-done').onclick = closeSettings

// ---------- dev tools (YesDrip only) ----------
function setUi(cfg: UiConfig, persist: boolean): void {
  uiCfg = cfg
  if (persist) saveLocalUi(cfg)
  applyUi(cfg)
  applyGraphics()
  if (!cfg.tabs.includes(view.dataset.page ?? '')) openPage(cfg.tabs[0])
}

const devCtx: DevCtx = {
  defaults: () => uiDefaults,
  current: () => uiCfg,
  set: setUi,
  me: () => account?.name ?? '',
  toast,
  copy: (text) => ml.copy(text),
  grant: async (player, caseId, count) => {
    const r: Result<{ player: string }> = await ml.grant(player, caseId, count)
    if (!r.ok) throw new Error(r.error)
    refreshMe()
    return `Gave ${count} ${L(caseById(caseId)?.name) || caseId} to ${r.data.player}`
  },
  give: async (player, item) => {
    const r: Result<{ player: string }> = await ml.give(player, item)
    if (!r.ok) throw new Error(r.error)
    refreshMe()
    return `Gave ${L(itemById(item)?.name) || item} to ${r.data.player}`
  },
  preview: (caseId) => {
    const it = rollLocal(caseId)
    if (it) playCase({ caseId, item: it.id, duplicate: false, preview: true })
  },
  eggs: {
    'Arech Shoe': () => previewSecret(() => {
      if (!$('logo').querySelector('.logo-shoe')) $('logo').click()
    }),
    'Arech Driller': showDriller,
    'Arech Moon': () => {
      openPage('home')
      showMoon()
    },
    'Lumen Math': () => {
      openPage('home')
      showLumen()
    }
  },
  close: () => closeDev(),
  fakeChanged: () => {
    renderIdentity()
    renderOrnaments()
    refreshMe()
    renderFriends()
    renderPlay()
    syncChat()
    if (!$('profile-pop').hidden) toggleProfile(true)
  },
  createTest: (name) => createTestProfile(name),
  deleteTest: (name) => deleteTestProfile(name),
  paused: async () => {
    const r: Result<Array<{ name: string; reason: string; at: number }>> = await ml.pausedList()
    if (!r.ok) throw new Error(r.error)
    return r.data
  },
  unpause: async (player) => {
    const r: Result<{ player: string }> = await ml.unpause(player)
    if (!r.ok) throw new Error(r.error)
    return `${r.data.player} can play again.`
  },
  server: {
    available: () => ml.consoleAvailable(),
    status: () => ml.consoleStatus(),
    send: (cmd) => ml.consoleSend(cmd),
    power: (signal) => ml.consolePower(signal)
  }
}
function openDev(): void {
  if (!isDev(account?.name)) return
  closeSettings()
  renderDev(devCtx)
  show('devtools', true)
  $('btn-dev-done').focus()
}
function closeDev(): void { show('devtools', false) }
$('btn-dev').onclick = () => ($('devtools').hidden ? openDev() : closeDev())
$('btn-dev-done').onclick = closeDev

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (document.querySelector('.case-overlay')) return
  if (!$('settings').hidden) closeSettings()
  else if (!$('devtools').hidden) closeDev()
  else if (!$('profile-pop').hidden) toggleProfile(false)
  else if (!$('crash').hidden) show('crash', false)
  else if (view.dataset.page !== 'home' && !document.querySelector('.overlay:not([hidden])') && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) openPage('home')
})

// ---------- updates ----------
// A newer McLauncher is required: Play turns into the update button until it's installed.
ml.onUpdateState((u: UpdateState) => {
  const was = update.state
  update = u
  if (u.state === 'downloading' && was !== 'downloading') toast(t('update.downloading', { v: u.version }))
  if (u.state === 'ready' && was !== 'ready') {
    sfx.success()
    toast(t('update.ready', { v: u.version }), { label: t('update.restart'), run: installUpdate })
  }
  renderPlay()
})
ml.updateState().then((u: UpdateState) => { update = u; renderPlay() })

async function installUpdate(): Promise<void> {
  const r: { ok: boolean; error?: string } = await ml.installUpdate()
  if (!r?.ok) toast(r?.error === 'The update is still downloading.' ? t('update.wait') : t('update.busy'))
}

/** While McLauncher stays open, pick up new news, advent events, modpack and items without a restart. */
async function refreshContent(): Promise<void> {
  content = await ml.content()
  uiDefaults = normalizeUi(content.ui)
  if (!localUi()) setUi(uiDefaults, false)
  await refreshCatalog()
  renderMods()
  refreshMe()
  refreshPlayers()
}

// ---------- text that depends on the language ----------
function renderLocalized(): void {
  renderCountdown()
  renderTeams()
  if (restartAt) renderRestart()
  renderStatus()
  renderCosmetics()
  renderPlay()
  renderLog()
  renderMods()
  renderSecretCount()
  music.onChange()
  renderIdentity()
}

// ---------- start ----------
async function init(): Promise<void> {
  const cfg = await ml.config()
  christmas = cfg.christmas
  mcVersion = cfg.minecraft
  $('hero-title').textContent = cfg.serverName
  $('app-version').textContent = `v${cfg.version}`
  settings = await ml.getSettings()
  content = await ml.content()
  uiDefaults = normalizeUi(content.ui)
  uiCfg = normalizeUi(localUi() ?? content.ui)
  applyUi(uiCfg)
  applySettings()
  await refreshCatalog()
  initSecrets({
    toast,
    goHome,
    setCash: (on) => scene.setCash(on),
    // Test profiles already own everything, and need a real sign-in for rewards.
    claim: async (id) => {
      if (!account || testing()) return null
      const r: Result<{ item: string; fresh: boolean }> = await ml.claimSecret(id)
      if (!r.ok) return null
      if (r.data.fresh) refreshMe()
      return r.data
    },
    itemName: (id) => L(itemById(id)?.name) || id
  })
  initTeams({
    toast,
    teammateOn: (name) => void popup('team', t('notify.teammateOn', { name }), t('notify.teammateOnBody'), () => openPage('teams')),
    badge: (n) => {
      const c = $('teams-count')
      c.hidden = !n
      c.textContent = `(${n})`
    }
  })
  initShots({ toast, openChannel: (id) => void openChannel(id).then(() => openPage('chat')) })
  openPage(uiCfg.tabs[0])
  renderLocalized()
  logLines.push(...((await ml.getLog()) as string[]))
  renderLog()
  showAccount(await ml.restore())
  refreshStatus()
  refreshPlayers()
  setInterval(refreshStatus, 30_000)
  setInterval(renderCountdown, 60_000)
  setInterval(refreshContent, (cfg.updateCheckMinutes ?? 10) * 60_000)
  const tracks: Track[] = await ml.music()
  music.load(tracks)
  if (settings.music) music.start()
}
init()

// Used by the dev screenshot hook (MCL_SCREENSHOT_JS) to preview states.
Object.assign(window, { __ml: { showAccount, openPage, toast, cos, renderCosmetics, playCase, openDev } })
