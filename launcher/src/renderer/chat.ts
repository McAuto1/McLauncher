import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import { CONFIG, type Account } from '../shared/config'
import { $, esc, head } from './util'
import { lang, t, type Key } from './i18n'
import { sfx } from './sfx'

/**
 * Chat: channels everyone reads, plus private messages. Lives on Supabase, so it works while the Minecraft
 * server is off. Sign-in goes through the main process (Mojang confirms the account, see main/chat.ts).
 * The database decides who reads what (row level security), and does the anti-spam and word filter.
 * General is bridged with the game chat by McLauncherGuard when the server is on.
 */

export interface Profile { id: string; mc_uuid: string; name: string; admin: boolean; test: boolean; last_seen: string }
const COLS = 'id, mc_uuid, name, admin, test, last_seen'
interface Channel { id: string; name_en: string; name_es: string; sort: number; admin_only: boolean }
interface Msg {
  id: number; channel: string; author: string | null; author_mc: string; author_name: string
  body: string; source: 'launcher' | 'game'; created_at: string
}
interface Dm { id: number; sender: string; recipient: string; body: string; created_at: string; read_at: string | null }
type View = { kind: 'channel'; id: string } | { kind: 'dm'; id: string }

export interface ChatCtx {
  /** True while the chat page is on screen. */
  isOpen: () => boolean
  /** Rail badge: unread private messages, plus a dot for unread channel messages. */
  badge: (dms: number, channels: boolean) => void
  /** The list of chat players changed (the Friends tab shows them). */
  players: () => void
}

const PAGE = 80
const ml = window.ml

/** One Supabase client per identity: 'main' is the real account, 'test:<name>' a test profile. */
const clients = new Map<string, SupabaseClient>()
let idKey = ''
let testName: string | null = null
let live: RealtimeChannel | null = null
let liveOn: SupabaseClient | null = null
let ctx: ChatCtx
let account: Account | null = null
let state: 'off' | 'signing' | 'ready' | 'error' = 'off'
let errorText = ''
let me: Profile | null = null
let channels: Channel[] = []
const profiles = new Map<string, Profile>()
const logs = new Map<string, Msg[]>()
const full = new Set<string>()
const unread = new Map<string, number>()
let dms: Dm[] = []
let view: View = { kind: 'channel', id: 'general' }
let picking = false
let pickQuery = ''

const plainUuid = (u: string) => u.replace(/-/g, '').toLowerCase()
const keyFor = (test: string | null) => (test ? `test:${test.toLowerCase()}` : 'main')
const readKey = (ch: string) => (idKey === 'main' || !idKey ? `ml.chat.read.${ch}` : `ml.chat.read.${idKey}.${ch}`)
/** Skin head for a chat player. Test profiles have no Minecraft account, so their name is used. */
export const headOf = (p: { mc_uuid: string; name: string; test?: boolean }, size = 32) => head(p.test || p.mc_uuid.startsWith('test:') ? p.name : p.mc_uuid, size)
const lastRead = (ch: string) => Number(localStorage.getItem(readKey(ch)) ?? 0)
const channelName = (c: Channel) => (lang() === 'es' ? c.name_es : c.name_en)
const timeFmt = () => new Intl.DateTimeFormat(lang(), { hour: '2-digit', minute: '2-digit' })
const dayFmt = () => new Intl.DateTimeFormat(lang(), { weekday: 'long', day: 'numeric', month: 'long' })

/** Errors raised by the database rules, in the player's language. */
const KNOWN: Record<string, Key> = {
  'Slow down a little': 'chat.err.slow',
  'You just sent that': 'chat.err.repeat',
  'You are muted for now': 'chat.err.muted',
  'Only admins post here': 'chat.err.admins',
  'Empty message': 'chat.err.empty'
}
const friendly = (m: string) => {
  const k = Object.keys(KNOWN).find((x) => m.includes(x))
  return k ? t(KNOWN[k]) : m
}

const storageKey = (key: string) => (key === 'main' ? 'ml.chat.session' : `ml.chat.session.${key}`)
function clientFor(key: string): SupabaseClient {
  let c = clients.get(key)
  if (!c) {
    c = createClient(CONFIG.chatUrl, CONFIG.chatKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: storageKey(key) }
    })
    clients.set(key, c)
  }
  return c
}
const db = () => clientFor(idKey || 'main')

/** The text of an error from the mc-auth function. */
async function fnError(e: unknown): Promise<string> {
  const res = (e as { context?: Response }).context
  try { if (res) return String((await res.json()).error ?? res.statusText) } catch { /* not json */ }
  return e instanceof Error ? e.message : String(e)
}

// ---------------------------------------------------------------- sign-in and loading

/**
 * Called whenever the signed-in Minecraft account changes (null = signed out), or the admin switches
 * to a test profile (test = its name) or back (test = null).
 */
export async function setChatAccount(a: Account | null, c: ChatCtx, test: string | null = null): Promise<void> {
  ctx = c
  const key = a ? keyFor(test) : ''
  if (a?.uuid === account?.uuid && key === idKey && state !== 'error') return
  if (live && liveOn) await liveOn.removeChannel(live).catch(() => {})
  live = null
  liveOn = null
  account = a
  testName = a ? test : null
  idKey = key
  me = null
  logs.clear()
  full.clear()
  unread.clear()
  dms = []
  if (!a) {
    state = 'off'
    await clientFor('main').auth.signOut({ scope: 'local' }).catch(() => {})
    render()
    ctx.players()
    return
  }
  await connect()
}

/** Make sure the real account has a chat session (Mojang confirms it through the main process). */
async function signInMain(): Promise<void> {
  if (!account) throw new Error(t('chat.signedOut'))
  const sb = clientFor('main')
  const { data } = await sb.auth.getSession()
  if (data.session && plainUuid(String(data.session.user.user_metadata?.mc_uuid ?? '')) === plainUuid(account.uuid)) return
  const r = await ml.chatSignIn()
  if (!r.ok) throw new Error(r.error)
  const { error } = await sb.auth.setSession({ access_token: r.data.access_token, refresh_token: r.data.refresh_token })
  if (error) throw error
}

/** Make sure a test profile exists in the chat and has a session. The admin's real session vouches for it. */
async function signInTest(name: string): Promise<void> {
  const sb = clientFor(keyFor(name))
  const { data } = await sb.auth.getSession()
  if (data.session && data.session.user.user_metadata?.mc_uuid === keyFor(name)) return
  await signInMain()
  const { data: r, error } = await clientFor('main').functions.invoke('mc-auth', { body: { step: 'test', name } })
  if (error) throw new Error(await fnError(error))
  const { error: se } = await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token })
  if (se) throw se
}

async function connect(): Promise<void> {
  if (!account) return
  const key = idKey
  state = 'signing'
  render()
  try {
    if (testName) await signInTest(testName)
    else await signInMain()
    if (key !== idKey) return
    await load()
    if (key !== idKey) return
    state = 'ready'
  } catch (e) {
    if (key !== idKey) return
    state = 'error'
    errorText = e instanceof Error ? e.message : String(e)
  }
  render()
  ctx.players()
}

/** Register a new test profile in the chat (so others can see and message it) without switching to it. */
export async function createTestProfile(name: string): Promise<void> {
  await signInTest(name)
  await refreshProfiles()
}

/** Delete a test profile from the chat. Its DMs go with it, its channel messages stay. */
export async function deleteTestProfile(name: string): Promise<void> {
  await signInMain()
  const { error } = await clientFor('main').functions.invoke('mc-auth', { body: { step: 'test-delete', name } })
  if (error) throw new Error(await fnError(error))
  const key = keyFor(name)
  localStorage.removeItem(storageKey(key))
  clients.delete(key)
  await refreshProfiles()
}

/** Everyone in the chat (real players and test profiles), for the Friends tab. */
export const chatPlayers = (): Profile[] => (state === 'ready' ? [...profiles.values()] : [])

async function refreshProfiles(): Promise<void> {
  if (state !== 'ready') return
  const { data } = await db().from('profiles').select(COLS)
  if (!data) return
  profiles.clear()
  for (const p of data as Profile[]) profiles.set(p.id, p)
  render()
  ctx.players()
}

/** Open a private chat with a player (by chat id). Returns false if they aren't in the chat. */
export async function openDm(id: string): Promise<boolean> {
  if (!profiles.has(id)) await refreshProfiles()
  if (!profiles.has(id) || id === me?.id) return false
  await select({ kind: 'dm', id })
  return true
}

async function load(): Promise<void> {
  const sb = db()
  const uid = (await sb.auth.getUser()).data.user?.id
  const [ch, pr, dm] = await Promise.all([
    sb.from('channels').select('*').order('sort'),
    sb.from('profiles').select(COLS),
    sb.from('dms').select('*').order('id', { ascending: false }).limit(500)
  ])
  if (ch.error) throw ch.error
  if (pr.error) throw pr.error
  if (dm.error) throw dm.error
  channels = ch.data as Channel[]
  profiles.clear()
  for (const p of pr.data as Profile[]) profiles.set(p.id, p)
  me = (uid && profiles.get(uid)) || null
  if (!me) throw new Error(t('chat.noProfile'))
  dms = (dm.data as Dm[]).reverse()
  if (!channels.some((c) => c.id === (view.kind === 'channel' ? view.id : ''))) view = { kind: 'channel', id: 'general' }

  // Unread per channel. The first time on this PC, everything already there counts as read.
  await Promise.all(channels.map(async (c) => {
    const { data } = await sb.from('messages').select('id').eq('channel', c.id).order('id', { ascending: false }).limit(1)
    const newest = (data?.[0] as { id: number } | undefined)?.id ?? 0
    if (localStorage.getItem(readKey(c.id)) === null) localStorage.setItem(readKey(c.id), String(newest))
    const { count } = await sb.from('messages').select('id', { count: 'exact', head: true }).eq('channel', c.id).gt('id', lastRead(c.id))
    unread.set(c.id, count ?? 0)
  }))

  liveOn = sb
  live = sb.channel(`chat-${idKey}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => void onMessage(p.new as Msg))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dms' }, (p) => void onDm(p.new as Dm))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dms' }, (p) => onDmRead(p.new as Dm))
    .subscribe()
  if (view.kind === 'channel') await loadChannel(view.id)
}

async function loadChannel(id: string, older = false): Promise<void> {
  const have = logs.get(id) ?? []
  if (have.length && !older) return
  let q = db().from('messages').select('*').eq('channel', id).order('id', { ascending: false }).limit(PAGE)
  if (older && have.length) q = q.lt('id', have[0].id)
  const { data, error } = await q
  if (error) throw error
  const got = (data as Msg[]).reverse()
  if (got.length < PAGE) full.add(id)
  logs.set(id, [...got, ...have])
}

async function ensureProfile(id: string | null): Promise<void> {
  if (!id || profiles.has(id)) return
  const { data } = await db().from('profiles').select(COLS).eq('id', id).maybeSingle()
  if (data) {
    profiles.set(id, data as Profile)
    ctx.players()
  }
}

// ---------------------------------------------------------------- live updates

async function onMessage(m: Msg): Promise<void> {
  await ensureProfile(m.author)
  const log = logs.get(m.channel)
  if (log && !log.some((x) => x.id === m.id)) log.push(m)
  const looking = ctx.isOpen() && view.kind === 'channel' && view.id === m.channel && document.hasFocus()
  if (looking) localStorage.setItem(readKey(m.channel), String(m.id))
  else if (m.author !== me?.id) unread.set(m.channel, (unread.get(m.channel) ?? 0) + 1)
  if (!looking && me && m.author !== me.id && new RegExp(`@${me.name}\\b`, 'i').test(m.body)) sfx.ping()
  render(looking)
}

async function onDm(d: Dm): Promise<void> {
  if (dms.some((x) => x.id === d.id)) return
  await ensureProfile(d.sender)
  await ensureProfile(d.recipient)
  dms.push(d)
  const other = d.sender === me?.id ? d.recipient : d.sender
  const looking = ctx.isOpen() && view.kind === 'dm' && view.id === other && document.hasFocus()
  if (d.recipient === me?.id) {
    if (looking) void markRead(other)
    else sfx.ping()
  }
  render(looking)
}

function onDmRead(d: Dm): void {
  const x = dms.find((y) => y.id === d.id)
  if (x) x.read_at = d.read_at
  render()
}

async function markRead(other: string): Promise<void> {
  if (!me) return
  const now = new Date().toISOString()
  let changed = false
  for (const d of dms) if (d.sender === other && d.recipient === me.id && !d.read_at) { d.read_at = now; changed = true }
  if (!changed) return
  await db().from('dms').update({ read_at: now }).eq('sender', other).eq('recipient', me.id).is('read_at', null)
  render()
}

// ---------------------------------------------------------------- actions

/** The chat page was opened or closed. */
export function chatShown(on: boolean): void {
  if (!on) return
  if (state === 'error') void connect()
  else void select(view)
}

async function select(v: View): Promise<void> {
  view = v
  picking = false
  if (v.kind === 'channel') {
    try { await loadChannel(v.id) } catch (e) { errorText = friendly(String((e as Error).message ?? e)) }
    const log = logs.get(v.id) ?? []
    if (log.length) localStorage.setItem(readKey(v.id), String(log[log.length - 1].id))
    unread.set(v.id, 0)
  } else {
    void markRead(v.id)
  }
  render(true)
  $<HTMLTextAreaElement>('chat-input')?.focus()
}

async function send(): Promise<void> {
  const input = $<HTMLTextAreaElement>('chat-input')
  const body = input.value.trim()
  if (!body || !me) return
  const note = $('chat-note')
  note.textContent = ''
  input.disabled = true
  const { error } = view.kind === 'channel'
    ? await db().from('messages').insert({ channel: view.id, body, author: me.id, author_mc: me.mc_uuid, author_name: me.name })
    : await db().from('dms').insert({ sender: me.id, recipient: view.id, body })
  input.disabled = false
  input.focus()
  if (error) {
    note.textContent = friendly(error.message)
    sfx.error()
    return
  }
  input.value = ''
  autosize(input)
}

function autosize(el: HTMLTextAreaElement): void {
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  el.classList.toggle('tall', el.scrollHeight > 120)
}

// ---------------------------------------------------------------- rendering

function conversations(): { other: Profile; last: Dm; unread: number }[] {
  if (!me) return []
  const byOther = new Map<string, { last: Dm; unread: number }>()
  for (const d of dms) {
    const other = d.sender === me.id ? d.recipient : d.sender
    const c = byOther.get(other) ?? { last: d, unread: 0 }
    c.last = d
    if (d.recipient === me.id && !d.read_at) c.unread++
    byOther.set(other, c)
  }
  return [...byOther.entries()]
    .filter(([id]) => profiles.has(id))
    .map(([id, c]) => ({ other: profiles.get(id)!, ...c }))
    .sort((a, b) => b.last.id - a.last.id)
}

function updateBadge(): void {
  const dmUnread = conversations().reduce((n, c) => n + c.unread, 0)
  const chUnread = [...unread.values()].some((n) => n > 0)
  ctx?.badge(dmUnread, chUnread)
}

function sideHtml(): string {
  const chs = channels.map((c) => {
    const n = unread.get(c.id) ?? 0
    const on = view.kind === 'channel' && view.id === c.id
    return `<button class="chat-ch${on ? ' on' : ''}${n ? ' has-unread' : ''}" data-ch="${esc(c.id)}" aria-current="${on}">
      <span class="chat-hash" aria-hidden="true">#</span><span class="chat-ch-name">${esc(channelName(c))}</span>
      ${n ? `<span class="chat-pill">${n > 99 ? '99+' : n}</span>` : ''}</button>`
  }).join('')
  const convs = conversations().map(({ other, last, unread: n }) => {
    const on = view.kind === 'dm' && view.id === other.id
    const mine = last.sender === me?.id
    return `<button class="chat-conv${on ? ' on' : ''}" data-dm="${esc(other.id)}" aria-current="${on}">
      <img class="chat-conv-head" src="${headOf(other)}" alt="" />
      <span class="chat-conv-text"><span class="chat-conv-name">${esc(other.name)}${testTag(other)}</span>
      <span class="chat-conv-last">${mine ? esc(t('chat.you')) + ' ' : ''}${esc(last.body)}</span></span>
      ${n ? `<span class="chat-pill">${n}</span>` : ''}</button>`
  }).join('')
  const self = me ? `<p class="chat-me"><img class="chat-conv-head" src="${headOf(me)}" alt="" /><span>${esc(t('chat.as'))} <b>${esc(me.name)}</b>${testTag(me)}</span></p>` : ''
  return `${self}<h3 class="chat-side-title">${esc(t('chat.channels'))}</h3>
    <nav class="chat-chs">${chs}</nav>
    <div class="chat-side-row"><h3 class="chat-side-title">${esc(t('chat.messages'))}</h3>
      <button class="chat-new" id="chat-new" title="${esc(t('chat.new'))}" aria-label="${esc(t('chat.new'))}"><svg><use href="#i-plus"/></svg></button></div>
    <nav class="chat-convs">${convs || `<p class="chat-empty-side">${esc(t('chat.noDms'))}</p>`}</nav>`
}

function pickerHtml(): string {
  const q = pickQuery.trim().toLowerCase()
  const list = [...profiles.values()]
    .filter((p) => p.id !== me?.id && (!q || p.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))
  return `<div class="chat-picker">
    <header class="chat-head"><h2 class="title-sm">${esc(t('chat.newTitle'))}</h2>
      <button class="btn-ghost" id="chat-pick-close">${esc(t('chat.cancel'))}</button></header>
    <input class="input" id="chat-pick-q" placeholder="${esc(t('chat.search'))}" value="${esc(pickQuery)}" autocomplete="off" />
    <div class="chat-pick-list">${list.map((p) => `<button class="chat-conv" data-dm="${esc(p.id)}">
      <img class="chat-conv-head" src="${headOf(p)}" alt="" /><span class="chat-conv-name">${esc(p.name)}${testTag(p)}</span></button>`).join('')
      || `<p class="muted">${esc(t('chat.nobody'))}</p>`}</div>
  </div>`
}

/** The small "Test" tag after a test profile's name. */
export const testTag = (p: { test?: boolean } | undefined) => (p?.test ? ` <span class="tag-test">${esc(t('tag.test'))}</span>` : '')

function messageRows(items: { id: number; who: string; mc: string; author: string | null; body: string; at: string; game?: boolean; test?: boolean }[]): string {
  const time = timeFmt()
  const day = dayFmt()
  const today = new Date().toDateString()
  const yesterday = new Date(Date.now() - 86_400_000).toDateString()
  let out = ''
  let prev: (typeof items)[number] | null = null
  for (const m of items) {
    const at = new Date(m.at)
    const d = at.toDateString()
    if (!prev || new Date(prev.at).toDateString() !== d) {
      out += `<li class="msg-day"><span>${esc(d === today ? t('chat.today') : d === yesterday ? t('chat.yesterday') : day.format(at))}</span></li>`
      prev = null
    }
    const cont = prev && prev.mc === m.mc && !!prev.game === !!m.game && at.getTime() - new Date(prev.at).getTime() < 5 * 60_000
    const mention = me && m.author !== me.id && new RegExp(`@${me.name}\\b`, 'i').test(m.body)
    const body = esc(m.body).replace(/@([A-Za-z0-9_]{1,16})/g, '<b class="msg-at">@$1</b>')
    out += cont
      ? `<li class="msg cont${mention ? ' mention' : ''}" data-id="${m.id}"><time class="msg-time-side">${time.format(at)}</time><p class="msg-body">${body}</p></li>`
      : `<li class="msg${mention ? ' mention' : ''}" data-id="${m.id}">
          <img class="msg-head" src="${headOf({ mc_uuid: m.mc, name: m.who, test: m.test })}" alt="" />
          <div class="msg-main"><p class="msg-meta">
            ${m.author && m.author !== me?.id ? `<button class="msg-name" data-dm="${esc(m.author)}" title="${esc(t('chat.dmWith', { name: m.who }))}">${esc(m.who)}</button>` : `<span class="msg-name">${esc(m.who)}</span>`}
            ${testTag(m)}
            ${m.game ? `<span class="msg-tag">${esc(t('chat.inGame'))}</span>` : ''}
            <time>${time.format(at)}</time></p>
          <p class="msg-body">${body}</p></div></li>`
    prev = m
  }
  return out
}

function mainHtml(): string {
  if (picking) return pickerHtml()
  let title = ''
  let sub = ''
  let rows = ''
  let canPost = true
  let placeholder = ''
  if (view.kind === 'channel') {
    const c = channels.find((x) => x.id === view.id)
    title = `# ${c ? channelName(c) : view.id}`
    sub = t(`chat.sub.${view.id}` as Key) === `chat.sub.${view.id}` ? '' : t(`chat.sub.${view.id}` as Key)
    canPost = !c?.admin_only || !!me?.admin
    placeholder = canPost ? t('chat.write', { where: c ? channelName(c) : '' }) : t('chat.err.admins')
    const log = logs.get(view.id) ?? []
    rows = (full.has(view.id) ? '' : `<li class="msg-older"><button class="btn-ghost" id="chat-older">${esc(t('chat.older'))}</button></li>`)
      + messageRows(log.map((m) => ({ id: m.id, who: m.author_name, mc: m.author_mc, author: m.author, body: m.body, at: m.created_at, game: m.source === 'game', test: m.author_mc.startsWith('test:') })))
    if (!log.length) rows = `<li class="chat-empty">${esc(t('chat.emptyChannel'))}</li>`
  } else {
    const other = profiles.get(view.id)
    title = other?.name ?? ''
    sub = t('chat.private')
    placeholder = t('chat.writeTo', { name: other?.name ?? '' })
    const list = dms.filter((d) => (d.sender === view.id && d.recipient === me?.id) || (d.recipient === view.id && d.sender === me?.id))
    rows = messageRows(list.map((d) => {
      const p = profiles.get(d.sender)
      return { id: d.id, who: p?.name ?? '?', mc: p?.mc_uuid ?? '', author: d.sender, body: d.body, at: d.created_at, test: p?.test }
    }))
    if (!list.length) rows = `<li class="chat-empty">${esc(t('chat.emptyDm', { name: other?.name ?? '' }))}</li>`
    const lastMine = [...list].reverse().find((d) => d.sender === me?.id)
    if (lastMine?.read_at && list[list.length - 1] === lastMine) rows += `<li class="msg-seen">${esc(t('chat.seen'))}</li>`
  }
  const other = view.kind === 'dm' ? profiles.get(view.id) : undefined
  const headImg = other ? `<img class="chat-head-img" src="${headOf(other, 40)}" alt="" />` : ''
  return `<header class="chat-head">${headImg}<div><h2 class="title-sm">${esc(title)}${testTag(other)}</h2>${sub ? `<p class="small">${esc(sub)}</p>` : ''}</div></header>
    <ol class="chat-log" id="chat-log" aria-live="polite">${rows}</ol>
    <form class="chat-compose" id="chat-form">
      <textarea class="input chat-input" id="chat-input" rows="1" maxlength="${view.kind === 'dm' ? 1000 : 500}"
        placeholder="${esc(placeholder)}" ${canPost ? '' : 'disabled'}></textarea>
      <button class="btn-primary chat-send" type="submit" ${canPost ? '' : 'disabled'} aria-label="${esc(t('chat.send'))}"><svg><use href="#i-send"/></svg></button>
    </form>
    <p class="chat-note small" id="chat-note" role="status"></p>`
}

function stateHtml(): string {
  if (state === 'off') return `<div class="chat-state"><p class="title-sm">${esc(t('chat.signedOut'))}</p></div>`
  if (state === 'signing') return `<div class="chat-state"><p class="muted">${esc(t('chat.connecting'))}</p></div>`
  return `<div class="chat-state"><p class="title-sm">${esc(t('chat.failed'))}</p><p class="muted">${esc(errorText)}</p>
    <button class="btn-ghost" id="chat-retry">${esc(t('chat.retry'))}</button></div>`
}

function render(scrollDown = false): void {
  updateBadge()
  const side = $('chat-side')
  const main = $('chat-main')
  if (!side || !main) return
  if (state !== 'ready') {
    side.innerHTML = ''
    main.innerHTML = stateHtml()
    const retry = document.getElementById('chat-retry')
    if (retry) retry.onclick = () => void connect()
    return
  }
  const logEl = document.getElementById('chat-log')
  const nearBottom = !logEl || logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 80
  const draft = (document.getElementById('chat-input') as HTMLTextAreaElement | null)?.value ?? ''
  const hadFocus = document.activeElement?.id === 'chat-input'
  const oldTop = logEl?.scrollTop ?? 0

  side.innerHTML = sideHtml()
  main.innerHTML = mainHtml()
  wire()

  const input = document.getElementById('chat-input') as HTMLTextAreaElement | null
  if (input) {
    input.value = draft
    autosize(input)
    if (hadFocus) input.focus()
  }
  const log = document.getElementById('chat-log')
  if (log) log.scrollTop = scrollDown || nearBottom ? log.scrollHeight : oldTop
}

function wire(): void {
  document.querySelectorAll<HTMLButtonElement>('#chat-side [data-ch]').forEach((b) => (b.onclick = () => void select({ kind: 'channel', id: b.dataset.ch! })))
  document.querySelectorAll<HTMLButtonElement>('#page-chat [data-dm]').forEach((b) => (b.onclick = () => void select({ kind: 'dm', id: b.dataset.dm! })))
  const nw = document.getElementById('chat-new')
  if (nw) nw.onclick = () => { picking = true; pickQuery = ''; render(); document.getElementById('chat-pick-q')?.focus() }
  const close = document.getElementById('chat-pick-close')
  if (close) close.onclick = () => { picking = false; render(true) }
  const q = document.getElementById('chat-pick-q') as HTMLInputElement | null
  if (q) q.oninput = () => {
    pickQuery = q.value
    const pos = q.selectionStart
    render()
    const again = document.getElementById('chat-pick-q') as HTMLInputElement
    again.focus()
    again.setSelectionRange(pos, pos)
  }
  const older = document.getElementById('chat-older')
  if (older && view.kind === 'channel') {
    const id = view.id
    older.onclick = async () => {
      const log = document.getElementById('chat-log')!
      const before = log.scrollHeight
      await loadChannel(id, true)
      render()
      const after = document.getElementById('chat-log')!
      after.scrollTop = after.scrollHeight - before
    }
  }
  const form = document.getElementById('chat-form') as HTMLFormElement | null
  const input = document.getElementById('chat-input') as HTMLTextAreaElement | null
  if (form && input) {
    form.onsubmit = (e) => { e.preventDefault(); void send() }
    input.oninput = () => autosize(input)
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() }
    }
  }
}

/** Re-render after a language change. */
export function renderChat(): void { render() }
