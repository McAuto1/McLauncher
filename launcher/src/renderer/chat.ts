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

export type Activity = 'offline' | 'launcher' | 'minecraft' | 'lgs'
export interface Profile {
  id: string; mc_uuid: string; name: string; admin: boolean; test: boolean; last_seen: string
  activity: Activity; dnd: boolean; seen_at: string | null; lgs_at: string | null
}
const COLS = 'id, mc_uuid, name, admin, test, last_seen, activity, dnd, seen_at, lgs_at'
interface Friend { requester: string; addressee: string; accepted: boolean; created_at: string }
interface Channel { id: string; name_en: string; name_es: string; sort: number; admin_only: boolean; private?: boolean; system?: boolean; team?: string | null; locked?: boolean }
interface Msg {
  id: number; channel: string; author: string | null; author_mc: string; author_name: string
  body: string; source: 'launcher' | 'game' | 'log'; created_at: string; deleted_at: string | null; image?: string | null
}
interface Dm { id: number; sender: string; recipient: string; body: string; created_at: string; read_at: string | null; deleted_at: string | null }
type View = { kind: 'channel'; id: string } | { kind: 'dm'; id: string }

export interface ChatCtx {
  /** True while the chat page is on screen. */
  isOpen: () => boolean
  /** Rail badge: unread private messages, plus a dot for unread channel messages. */
  badge: (dms: number, channels: boolean) => void
  /** Players, their status, or friend requests changed (the Friends tab shows them). */
  players: () => void
  /** Someone sent you a friend request. */
  friendRequest: (from: Profile) => void
  /** Open private chats changed: the rail shows them under the chat button. */
  dms: (list: RailDm[]) => void
  /** Signed in (or switched profile), or something about teams changed: the Teams tab reloads. */
  teams?: () => void
  /** Something worth a Windows popup while McLauncher isn't in front (the app decides). */
  notify?: (kind: 'dm' | 'team' | 'mention', title: string, body: string, open: () => void) => void
  /** The server's restart time (epoch ms) changed, or 0 when none is planned. */
  restart?: (at: number) => void
  /** A DM arrived (for the game: McLauncher passes DMs to the companion mod). */
  dmIn?: (from: Profile, body: string, id: number) => void
}

/** One open private chat, as the rail shows it. */
export interface RailDm { id: string; name: string; head: string; dot: string; unread: number; on: boolean }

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
let friends: Friend[] = []
/** What this launcher tells everyone: set by the app (launcher / minecraft) and the do-not-disturb switch. */
let myActivity: Activity = 'launcher'
let myDnd = localStorage.getItem('ml.dnd') === '1'
let view: View = { kind: 'channel', id: 'general' }
let picking = false
let pickQuery = ''
/** Admins: the "add channel" form is open. */
let addingCh = false
/** #critical-logs: is a password set, and until when it's open for me (0 = closed). */
let vault: { set: boolean; until: number } | null = null
let vaultNote = ''
let vaultBusy = false
let vaultTimer: ReturnType<typeof setTimeout> | null = null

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
  'Empty message': 'chat.err.empty',
  'only delete your messages': 'chat.err.delete',
  'Too many requests waiting': 'friends.err.many'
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
/** The signed-in Supabase client, for the Teams tab and screenshots (null until signed in). */
export const chatDb = (): SupabaseClient | null => (state === 'ready' ? db() : null)
/** Public address of a screenshot posted in chat. */
export const shotUrl = (path: string) => `${CONFIG.chatUrl}/storage/v1/object/public/shots/${path}`
/** Team colours (team id → CSS colour), set by the Teams tab, for team channels in the list. */
export const teamColors = new Map<string, string>()
/** Show a channel (team chat, #builds) from elsewhere in the app. */
export async function openChannel(id: string): Promise<void> {
  if (!channels.some((c) => c.id === id)) await reloadChannels()
  await select({ kind: 'channel', id })
}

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
  vault = null
  if (vaultTimer) clearTimeout(vaultTimer)
  full.clear()
  unread.clear()
  dms = []
  friends = []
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
    ctx.teams?.()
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
  const [ch, pr, dm, fr] = await Promise.all([
    sb.from('channels').select('*').order('sort'),
    sb.from('profiles').select(COLS),
    sb.from('dms').select('*').is('deleted_at', null).order('id', { ascending: false }).limit(500),
    sb.from('friends').select('*')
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
  friends = (fr.data as Friend[] | null) ?? []
  void ping()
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
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dms' }, (p) => onDmChange(p.new as Dm))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => onMessageChange(p.new as Msg))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (p) => onProfile(p.new as Profile))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friends' }, (p) => void onFriends(p.eventType, p.new as Friend))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channels' }, () => void reloadChannels())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, () => ctx.teams?.())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'server_state' }, (p) => ctx.restart?.(restartMs(p.new)))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'team_invites' }, () => ctx.teams?.())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'team_members' }, () => { void reloadChannels(); ctx.teams?.() })
    .subscribe()
  if (view.kind === 'channel') await loadChannel(view.id)
  const { data: st } = await sb.from('server_state').select('restart_at').maybeSingle()
  ctx.restart?.(restartMs(st))
}
const restartMs = (row: unknown) => {
  const at = (row as { restart_at?: string | null } | null)?.restart_at
  return at ? Date.parse(at) : 0
}

async function loadChannel(id: string, older = false): Promise<void> {
  const have = logs.get(id) ?? []
  if (have.length && !older) return
  let q = db().from('messages').select('*').eq('channel', id).is('deleted_at', null).order('id', { ascending: false }).limit(PAGE)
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
  const mention = !!me && m.author !== me.id && new RegExp(`@${me.name}\\b`, 'i').test(m.body)
  if (!looking && me && !myDnd && mention) sfx.ping()
  const ch = channels.find((c) => c.id === m.channel)
  if (me && m.author !== me.id && !myDnd && !ch?.system && (mention || ch?.team)) {
    const where = ch ? channelName(ch) : m.channel
    ctx.notify?.(ch?.team ? 'team' : 'mention', `${m.author_name} · ${where}`, m.body, () => void openChannel(m.channel))
  }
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
    else if (!myDnd) sfx.ping()
    const from = profiles.get(d.sender)
    if (from) {
      ctx.dmIn?.(from, d.body, d.id)
      if (!myDnd) ctx.notify?.('dm', from.name, d.body, () => void openDm(from.id))
    }
  }
  render(looking)
}

function onDmChange(d: Dm): void {
  if (d.deleted_at) dms = dms.filter((y) => y.id !== d.id)
  else {
    const x = dms.find((y) => y.id === d.id)
    if (x) x.read_at = d.read_at
  }
  render()
}

function onMessageChange(m: Msg): void {
  if (!m.deleted_at) return
  const log = logs.get(m.channel)
  if (log) logs.set(m.channel, log.filter((x) => x.id !== m.id))
  render()
}

function onProfile(p: Profile): void {
  if (!p?.id) return
  profiles.set(p.id, p)
  if (p.id === me?.id) me = p
  ctx.players()
}

async function onFriends(kind: string, f: Friend): Promise<void> {
  const before = new Set(friends.filter((x) => !x.accepted && x.addressee === me?.id).map((x) => x.requester))
  const { data } = await db().from('friends').select('*')
  friends = (data as Friend[] | null) ?? friends
  if (kind === 'INSERT' && f?.addressee === me?.id && !before.has(f.requester)) {
    await ensureProfile(f.requester)
    const from = profiles.get(f.requester)
    if (from) ctx.friendRequest(from)
  }
  ctx.players()
}

// ---------------------------------------------------------------- friends and status

/** How long a launcher heartbeat counts. The launcher pings every 45 s. */
const FRESH_MS = 120_000
/** How long the game server's "is online" report counts (it reports every 30 s). */
const LGS_FRESH_MS = 90_000

/** A player's status: what they're doing, and whether they've turned on do not disturb. */
export function statusOf(p: Profile): { activity: Activity; dnd: boolean } {
  const now = Date.now()
  // The game server's word wins: nobody plays La Gran Serie unseen.
  if (p.lgs_at && now - Date.parse(p.lgs_at) < LGS_FRESH_MS) return { activity: 'lgs', dnd: p.dnd }
  if (p.activity !== 'offline' && p.seen_at && now - Date.parse(p.seen_at) < FRESH_MS) return { activity: p.activity, dnd: p.dnd }
  return { activity: 'offline', dnd: false }
}

export interface FriendRow { profile: Profile; activity: Activity; dnd: boolean }
const row = (id: string): FriendRow | null => {
  const p = profiles.get(id)
  return p ? { profile: p, ...statusOf(p) } : null
}
const other = (f: Friend) => (f.requester === me?.id ? f.addressee : f.requester)
/** Accepted friends, incoming requests, and requests you sent. */
export function friendLists(): { friends: FriendRow[]; incoming: FriendRow[]; outgoing: FriendRow[] } {
  if (state !== 'ready' || !me) return { friends: [], incoming: [], outgoing: [] }
  const pick = (fs: Friend[]) => fs.map((f) => row(other(f))).filter((x): x is FriendRow => !!x)
  return {
    friends: pick(friends.filter((f) => f.accepted)),
    incoming: pick(friends.filter((f) => !f.accepted && f.addressee === me!.id)),
    outgoing: pick(friends.filter((f) => !f.accepted && f.requester === me!.id))
  }
}
/** The signed-in chat profile (or null before sign-in). */
export const myProfile = (): Profile | null => (state === 'ready' ? me : null)

async function rpcOrThrow(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db().rpc(fn, args)
  if (error) throw new Error(friendly(error.message))
  return data
}
/** Send a friend request (accepts theirs if they already asked). Returns 'sent', 'accepted' or 'already'. */
export async function addFriend(id: string): Promise<string> {
  const r = String(await rpcOrThrow('friend_request', { p_to: id }))
  await onFriends('', null as unknown as Friend)
  return r
}
export async function acceptFriend(id: string): Promise<void> {
  await rpcOrThrow('friend_accept', { p_from: id })
  await onFriends('', null as unknown as Friend)
}
/** Decline a request, cancel yours, or unfriend. */
export async function removeFriend(id: string): Promise<void> {
  await rpcOrThrow('friend_remove', { p_other: id })
  await onFriends('', null as unknown as Friend)
}

/** Tell everyone what you're doing. Called on changes and every 45 s. */
async function ping(): Promise<void> {
  if (state === 'off' || !me) return
  await db().rpc('presence_ping', { p_activity: myActivity, p_dnd: myDnd }).then(() => {}, () => {})
}
export function setActivity(a: Activity): void {
  if (a === myActivity) return
  myActivity = a
  void ping()
}
export const isDnd = () => myDnd
export function setDnd(on: boolean): void {
  myDnd = on
  localStorage.setItem('ml.dnd', on ? '1' : '0')
  void ping()
  ctx?.players()
}
setInterval(() => {
  void ping()
  // Statuses go stale on their own (a launcher that closed stops pinging), and delete buttons expire.
  ctx?.players()
  if (ctx?.isOpen()) render()
}, 45_000)
// McLauncher is closing: say so right away instead of fading out after 2 minutes.
addEventListener('beforeunload', () => {
  const c = clients.get(idKey || 'main')
  if (!c || !me) return
  void c.auth.getSession().then(({ data }) => {
    if (!data.session) return
    void fetch(`${CONFIG.chatUrl}/rest/v1/rpc/presence_ping`, {
      method: 'POST', keepalive: true,
      headers: { apikey: CONFIG.chatKey, Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_activity: 'offline', p_dnd: myDnd })
    })
  })
})

/** An admin added or removed a channel: fetch the list again. */
async function reloadChannels(): Promise<void> {
  const { data, error } = await db().from('channels').select('*').order('sort')
  if (error || !data) return
  channels = data as Channel[]
  for (const c of channels) if (!unread.has(c.id)) unread.set(c.id, 0)
  if (view.kind === 'channel' && !channels.some((c) => c.id === view.id)) await select({ kind: 'channel', id: 'general' })
  else render()
}
const isAdmin = () => !!me?.admin && !me.test

async function createChannel(nameEn: string, nameEs: string, adminOnly: boolean): Promise<void> {
  const id = String(await rpcOrThrow('channel_create', { p_name_en: nameEn, p_name_es: nameEs || null, p_admin_only: adminOnly }))
  addingCh = false
  await reloadChannels()
  await select({ kind: 'channel', id })
}

async function removeChannel(id: string): Promise<void> {
  try {
    await rpcOrThrow('channel_delete', { p_id: id })
    logs.delete(id)
    unread.delete(id)
    await reloadChannels()
  } catch (e) {
    const note = document.getElementById('chat-note')
    if (note) note.textContent = (e as Error).message
    sfx.error()
  }
}

/** Delete a message: yours in the first 5 minutes, or any channel message for admins. */
async function deleteMsg(kind: 'channel' | 'dm', id: number): Promise<void> {
  try {
    await rpcOrThrow(kind === 'channel' ? 'delete_message' : 'delete_dm', { p_id: id })
    if (kind === 'dm') dms = dms.filter((d) => d.id !== id)
    else for (const [ch, log] of logs) logs.set(ch, log.filter((m) => m.id !== id))
    render()
  } catch (e) {
    const note = document.getElementById('chat-note')
    if (note) note.textContent = (e as Error).message
    sfx.error()
  }
}
const canDelete = (author: string | null, at: string, kind: 'channel' | 'dm') =>
  !!me && ((kind === 'channel' && me.admin && !me.test) || (author === me.id && Date.now() - Date.parse(at) < 5 * 60_000))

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

/** Send a DM by chat id (the in-game reply box goes through here). Returns an error text, or null when sent. */
export async function sendDm(to: string, body: string): Promise<string | null> {
  if (state !== 'ready' || !me) return t('chat.signedOut')
  const { error } = await db().from('dms').insert({ sender: me.id, recipient: to, body: body.slice(0, 1000) })
  return error ? friendly(error.message) : null
}

/** Post a picture (already uploaded to the shots bucket) with a caption. */
export async function postImage(channel: string, image: string, body: string): Promise<string | null> {
  if (state !== 'ready' || !me) return t('chat.signedOut')
  const { error } = await db().from('messages').insert({ channel, body, image, author: me.id, author_mc: me.mc_uuid, author_name: me.name })
  return error ? friendly(error.message) : null
}

/** Channels the player can post pictures to: #builds and their team chat. */
export const shareTargets = (): { id: string; name: string; team: boolean }[] =>
  channels.filter((c) => (c.id === 'builds' || !!c.team) && !c.system).map((c) => ({ id: c.id, name: channelName(c), team: !!c.team }))

/** The chat page was opened or closed. */
export function chatShown(on: boolean): void {
  if (!on) return
  if (state === 'error') void connect()
  else void select(view)
}

async function select(v: View): Promise<void> {
  view = v
  picking = false
  const locked = v.kind === 'channel' && !!channels.find((c) => c.id === v.id)?.locked
  if (locked) await vaultStatus()
  if (v.kind === 'channel' && (!locked || vaultOpen())) {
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
  // Log channels still show their own count, but don't light up the rail dot (they post a lot).
  const chUnread = [...unread.entries()].some(([id, n]) => n > 0 && !channels.find((c) => c.id === id)?.system)
  ctx?.badge(dmUnread, chUnread)
  ctx?.dms(state === 'ready' ? conversations().map(({ other, unread: n }) => ({
    id: other.id, name: other.name, head: headOf(other), dot: statusDot(other), unread: n,
    on: ctx.isOpen() && view.kind === 'dm' && view.id === other.id
  })) : [])
}

function sideHtml(): string {
  const chs = channels.map((c) => {
    const n = unread.get(c.id) ?? 0
    const on = view.kind === 'channel' && view.id === c.id
    const del = isAdmin() && c.id !== 'general' && c.id !== 'news' && !c.system && !c.team
      ? `<button class="chat-ch-del" data-ch-del="${esc(c.id)}" title="${esc(t('chat.chDelete'))}" aria-label="${esc(t('chat.chDelete'))}"><svg><use href="#i-x"/></svg></button>`
      : ''
    return `<div class="chat-ch-row"><button class="chat-ch${on ? ' on' : ''}${n ? ' has-unread' : ''}" data-ch="${esc(c.id)}" aria-current="${on}">
      <span class="chat-hash" aria-hidden="true">${c.team ? `<i class="chat-team-dot" style="background:${esc(teamColors.get(c.team) ?? '#aaa')}"></i>` : c.private ? '<svg class="chat-lock"><use href="#i-lock"/></svg>' : '#'}</span><span class="chat-ch-name">${esc(channelName(c))}</span>
      ${n ? `<span class="chat-pill">${n > 99 ? '99+' : n}</span>` : ''}</button>${del}</div>`
  }).join('')
  const addBtn = isAdmin()
    ? `<button class="chat-new" id="chat-ch-add" title="${esc(t('chat.chAdd'))}" aria-label="${esc(t('chat.chAdd'))}" aria-expanded="${addingCh}"><svg><use href="#i-plus"/></svg></button>`
    : ''
  const addForm = isAdmin() && addingCh
    ? `<form class="chat-ch-form" id="chat-ch-form">
        <input class="input" id="chat-ch-en" maxlength="24" placeholder="${esc(t('chat.chNameEn'))}" autocomplete="off" required />
        <input class="input" id="chat-ch-es" maxlength="24" placeholder="${esc(t('chat.chNameEs'))}" autocomplete="off" />
        <label class="chat-ch-check"><input type="checkbox" id="chat-ch-admin" /> ${esc(t('chat.chAdminOnly'))}</label>
        <div class="chat-ch-actions"><button type="button" class="btn-ghost sm" id="chat-ch-cancel">${esc(t('chat.cancel'))}</button>
        <button class="btn-primary sm" id="chat-ch-create">${esc(t('chat.chCreate'))}</button></div>
        <p class="chat-ch-error" id="chat-ch-error" role="alert"></p>
      </form>`
    : ''
  const convs = conversations().map(({ other, last, unread: n }) => {
    const on = view.kind === 'dm' && view.id === other.id
    const mine = last.sender === me?.id
    return `<button class="chat-conv${on ? ' on' : ''}" data-dm="${esc(other.id)}" aria-current="${on}">
      <span class="head-wrap"><img class="chat-conv-head" src="${headOf(other)}" alt="" />${statusDot(other)}</span>
      <span class="chat-conv-text"><span class="chat-conv-name">${esc(other.name)}${testTag(other)}</span>
      <span class="chat-conv-last">${mine ? esc(t('chat.you')) + ' ' : ''}${esc(last.body)}</span></span>
      ${n ? `<span class="chat-pill">${n}</span>` : ''}</button>`
  }).join('')
  const self = me ? `<p class="chat-me"><img class="chat-conv-head" src="${headOf(me)}" alt="" /><span>${esc(t('chat.as'))} <b>${esc(me.name)}</b>${testTag(me)}</span></p>` : ''
  return `${self}<div class="chat-side-row first"><h3 class="chat-side-title">${esc(t('chat.channels'))}</h3>${addBtn}</div>
    ${addForm}<nav class="chat-chs">${chs}</nav>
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

/** A small coloured dot for a player's status, with the words in the tooltip. */
export function statusDot(p: Profile): string {
  const s = statusOf(p)
  return `<i class="st-dot st-${s.dnd ? 'dnd' : s.activity}${s.dnd ? ` st-under-${s.activity}` : ''}" title="${esc(statusText(s))}"></i>`
}
export const statusText = (s: { activity: Activity; dnd: boolean }) =>
  s.dnd ? `${t('presence.dnd')} · ${t(`presence.${s.activity}` as Key)}` : t(`presence.${s.activity}` as Key)

/** The small "Test" tag after a test profile's name. */
export const testTag = (p: { test?: boolean } | undefined) => (p?.test ? ` <span class="tag-test">${esc(t('tag.test'))}</span>` : '')

function messageRows(items: { id: number; who: string; mc: string; author: string | null; body: string; at: string; game?: boolean; log?: boolean; test?: boolean; image?: string | null }[], kind: 'channel' | 'dm'): string {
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
      + (m.image ? `<a class="msg-img" href="${esc(shotUrl(m.image))}" data-img="${esc(shotUrl(m.image))}"><img src="${esc(shotUrl(m.image))}" alt="" loading="lazy" /></a>` : '')
    const del = !m.log && canDelete(m.author, m.at, kind)
      ? `<button class="msg-del" data-del="${m.id}" title="${esc(t('chat.delete'))}" aria-label="${esc(t('chat.delete'))}"><svg><use href="#i-trash"/></svg></button>`
      : ''
    out += cont
      ? `<li class="msg cont${mention ? ' mention' : ''}" data-id="${m.id}"><time class="msg-time-side">${time.format(at)}</time><p class="msg-body">${body}</p>${del}</li>`
      : `<li class="msg${mention ? ' mention' : ''}" data-id="${m.id}">
          ${m.log ? '<span class="msg-head msg-head-log" aria-hidden="true"><svg><use href="#i-server"/></svg></span>' : `<img class="msg-head" src="${headOf({ mc_uuid: m.mc, name: m.who, test: m.test })}" alt="" />`}
          <div class="msg-main"><p class="msg-meta">
            ${m.author && m.author !== me?.id ? `<button class="msg-name" data-dm="${esc(m.author)}" title="${esc(t('chat.dmWith', { name: m.who }))}">${esc(m.who)}</button>` : `<span class="msg-name">${esc(m.who)}</span>`}
            ${testTag(m)}
            ${m.game ? `<span class="msg-tag">${esc(t('chat.inGame'))}</span>` : ''}
            ${m.log ? `<span class="msg-tag msg-tag-log">${esc(t('chat.logTag'))}</span>` : ''}
            <time>${time.format(at)}</time></p>
          <p class="msg-body">${body}</p></div>${del}</li>`
    prev = m
  }
  return out
}

// ---------------------------------------------------------------- #critical-logs (password)

const vaultOpen = (): boolean => !!vault && vault.until > Date.now()

async function vaultStatus(): Promise<void> {
  try {
    const r = (await rpcOrThrow('vault_status', {})) as { set: boolean; until: string | null }
    vault = { set: r.set, until: r.until ? Date.parse(r.until) : 0 }
  } catch {
    vault = { set: false, until: 0 }
  }
  armVaultTimer()
}

/** When it closes on its own: forget what was shown. */
function armVaultTimer(): void {
  if (vaultTimer) clearTimeout(vaultTimer)
  vaultTimer = null
  if (!vaultOpen()) return
  vaultTimer = setTimeout(() => {
    vault = vault && { ...vault, until: 0 }
    forgetLocked()
    render()
  }, vault!.until - Date.now() + 500)
}

function forgetLocked(): void {
  for (const c of channels) if (c.locked) { logs.delete(c.id); full.delete(c.id) }
}

function vaultHtml(): string {
  if (!vault?.set) return `<div class="chat-vault"><svg class="chat-vault-icon"><use href="#i-lock"/></svg><p class="title-sm">${esc(t('vault.title'))}</p><p class="muted">${esc(t('vault.unset'))}</p></div>`
  return `<form class="chat-vault" id="vault-form" autocomplete="off">
      <svg class="chat-vault-icon"><use href="#i-lock"/></svg>
      <p class="title-sm">${esc(t('vault.title'))}</p>
      <p class="muted">${esc(t('vault.explain'))}</p>
      <input class="input" id="vault-pass" type="password" autocomplete="off" maxlength="200" placeholder="${esc(t('vault.placeholder'))}" aria-label="${esc(t('vault.placeholder'))}" />
      <button class="btn-primary" type="submit" ${vaultBusy ? 'disabled' : ''}>${esc(t('vault.open'))}</button>
      <p class="small chat-vault-note" role="status">${esc(vaultNote)}</p>
    </form>`
}

async function openVault(): Promise<void> {
  const el = document.getElementById('vault-pass') as HTMLInputElement | null
  const pass = el?.value ?? ''
  if (!pass || vaultBusy) return
  vaultBusy = true
  vaultNote = ''
  try {
    const r = (await rpcOrThrow('vault_open', { p_password: pass })) as { ok: boolean; until?: string; error?: string; left?: number }
    if (el) el.value = ''
    if (r.ok && r.until) {
      vault = { set: true, until: Date.parse(r.until) }
      forgetLocked()
      armVaultTimer()
      vaultBusy = false
      await select(view)
      return
    }
    vaultNote = r.error === 'wait' ? t('vault.wait') : r.error === 'unset' ? t('vault.unset') : t('vault.wrong', { n: Math.max(0, r.left ?? 0) })
  } catch (e) {
    vaultNote = String((e as Error).message ?? e)
  }
  vaultBusy = false
  render()
}

async function closeVault(): Promise<void> {
  try { await rpcOrThrow('vault_close', {}) } catch { /* it closes on its own anyway */ }
  if (vault) vault.until = 0
  armVaultTimer()
  forgetLocked()
  render()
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
    title = `${c?.team ? '' : '# '}${c ? channelName(c) : view.id}`
    sub = c?.team ? t('chat.sub.team') : t(`chat.sub.${view.id}` as Key) === `chat.sub.${view.id}` ? '' : t(`chat.sub.${view.id}` as Key)
    canPost = !c?.system && (!c?.admin_only || !!me?.admin)
    placeholder = canPost ? t('chat.write', { where: c ? channelName(c) : '' }) : t(c?.system ? 'chat.logsOnly' : 'chat.err.admins')
    if (c?.locked && !vaultOpen()) {
      return `<header class="chat-head"><div><h2 class="title-sm">${esc(title)}</h2><p class="small">${esc(sub)}</p></div></header>${vaultHtml()}`
    }
    if (c?.locked) sub = t('vault.openUntil', { time: timeFmt().format(new Date(vault!.until)) })
    const log = logs.get(view.id) ?? []
    rows = (full.has(view.id) ? '' : `<li class="msg-older"><button class="btn-ghost" id="chat-older">${esc(t('chat.older'))}</button></li>`)
      + messageRows(log.map((m) => ({ id: m.id, who: m.author_name, mc: m.author_mc, author: m.author, body: m.body, at: m.created_at, game: m.source === 'game', log: m.source === 'log', test: m.author_mc.startsWith('test:'), image: m.image })), 'channel')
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
    }), 'dm')
    if (!list.length) rows = `<li class="chat-empty">${esc(t('chat.emptyDm', { name: other?.name ?? '' }))}</li>`
    const lastMine = [...list].reverse().find((d) => d.sender === me?.id)
    if (lastMine?.read_at && list[list.length - 1] === lastMine) rows += `<li class="msg-seen">${esc(t('chat.seen'))}</li>`
  }
  const other = view.kind === 'dm' ? profiles.get(view.id) : undefined
  const headImg = other ? `<img class="chat-head-img" src="${headOf(other, 40)}" alt="" />` : ''
  const closeBtn = view.kind === 'channel' && channels.find((c) => c.id === view.id)?.locked
    ? `<button class="btn-ghost sm chat-vault-close" id="vault-close">${esc(t('vault.close'))}</button>` : ''
  return `<header class="chat-head">${headImg}<div><h2 class="title-sm">${esc(title)}${testTag(other)}</h2>${sub ? `<p class="small">${esc(sub)}</p>` : ''}</div>${closeBtn}</header>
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
  const pass = (document.getElementById('vault-pass') as HTMLInputElement | null)?.value ?? ''
  const passFocus = document.activeElement?.id === 'vault-pass'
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
  const passEl = document.getElementById('vault-pass') as HTMLInputElement | null
  if (passEl) {
    passEl.value = pass
    if (passFocus) passEl.focus()
  }
  const log = document.getElementById('chat-log')
  if (log) log.scrollTop = scrollDown || nearBottom ? log.scrollHeight : oldTop
}

function wire(): void {
  document.querySelectorAll<HTMLButtonElement>('#chat-side [data-ch]').forEach((b) => (b.onclick = () => void select({ kind: 'channel', id: b.dataset.ch! })))
  document.querySelectorAll<HTMLButtonElement>('#page-chat [data-dm]').forEach((b) => (b.onclick = () => void select({ kind: 'dm', id: b.dataset.dm! })))
  const add = document.getElementById('chat-ch-add')
  if (add) add.onclick = () => { addingCh = !addingCh; render(); document.getElementById('chat-ch-en')?.focus() }
  const chCancel = document.getElementById('chat-ch-cancel')
  if (chCancel) chCancel.onclick = () => { addingCh = false; render() }
  const chForm = document.getElementById('chat-ch-form') as HTMLFormElement | null
  if (chForm) chForm.onsubmit = async (e) => {
    e.preventDefault()
    const btn = document.getElementById('chat-ch-create') as HTMLButtonElement
    btn.disabled = true
    try {
      await createChannel(
        (document.getElementById('chat-ch-en') as HTMLInputElement).value,
        (document.getElementById('chat-ch-es') as HTMLInputElement).value,
        (document.getElementById('chat-ch-admin') as HTMLInputElement).checked
      )
    } catch (err) {
      btn.disabled = false
      document.getElementById('chat-ch-error')!.textContent = (err as Error).message
      sfx.error()
    }
  }
  // Removing a channel takes two clicks too.
  document.querySelectorAll<HTMLButtonElement>('#chat-side [data-ch-del]').forEach((b) => (b.onclick = () => {
    if (!b.classList.contains('armed')) {
      document.querySelectorAll('#chat-side .chat-ch-del.armed').forEach((x) => x.classList.remove('armed'))
      b.classList.add('armed')
      b.title = t('chat.chDeleteSure')
      return
    }
    void removeChannel(b.dataset.chDel!)
  }))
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
  // Delete takes two clicks: the first one turns the bin red and asks.
  document.querySelectorAll<HTMLButtonElement>('#chat-log [data-del]').forEach((b) => (b.onclick = () => {
    if (!b.classList.contains('armed')) {
      document.querySelectorAll('#chat-log .msg-del.armed').forEach((x) => x.classList.remove('armed'))
      b.classList.add('armed')
      b.title = t('chat.deleteSure')
      return
    }
    void deleteMsg(view.kind, Number(b.dataset.del))
  }))
  document.querySelectorAll<HTMLAnchorElement>('#chat-log [data-img]').forEach((a) => (a.onclick = (e) => {
    e.preventDefault()
    const box = document.createElement('div')
    box.className = 'img-lightbox'
    box.innerHTML = `<img src="${esc(a.dataset.img!)}" alt="" />`
    box.onclick = () => box.remove()
    document.body.append(box)
  }))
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
  const vform = document.getElementById('vault-form') as HTMLFormElement | null
  if (vform) vform.onsubmit = (e) => { e.preventDefault(); void openVault() }
  const vclose = document.getElementById('vault-close')
  if (vclose) vclose.onclick = () => void closeVault()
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

let lastWatch = 0
/**
 * The server answers with players online: ask the database whether McLauncherGuard is still checking in.
 * If it stopped (plugin removed or turned off), the database posts a warning in #public-logs (at most every 30 min).
 */
export function logWatchdog(online: number): void {
  if (state !== 'ready' || online < 1 || Date.now() - lastWatch < 5 * 60_000) return
  lastWatch = Date.now()
  void db().rpc('log_watchdog', { p_online: online })
}
