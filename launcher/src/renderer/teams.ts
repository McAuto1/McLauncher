import { chatDb, chatPlayers, headOf, myProfile, openChannel, renderChat, statusDot, statusOf, teamColors, testTag, type Profile } from './chat'
import { $, esc } from './util'
import { t, type Key } from './i18n'
import { sfx } from './sfx'

/**
 * Teams tab. Any player makes a team (name + Minecraft colour) and invites people; only the creator invites
 * and kicks. One team each, up to 4 players, public. Leaving or being kicked means 24 h before another team.
 * The database (team_* functions) enforces all of it; this is only the screen. McLauncherGuard puts the teams
 * into the game (coloured names in the tab list, /tc team chat, the team HUD).
 */

export interface Team { id: string; name: string; color: string; owner: string | null; created_at: string }
interface Member { player: string; team: string; joined_at: string }
interface Invite { team: string; invitee: string; created_at: string }

/** Minecraft's named colours, as the game draws them. */
export const COLORS: Record<string, string> = {
  red: '#FF5555', gold: '#FFAA00', yellow: '#FFFF55', green: '#55FF55', aqua: '#55FFFF', blue: '#5555FF',
  light_purple: '#FF55FF', dark_red: '#AA0000', dark_green: '#00AA00', dark_aqua: '#00AAAA', dark_blue: '#0000AA',
  dark_purple: '#AA00AA', white: '#FFFFFF', gray: '#AAAAAA'
}
const MAX = 4

let teams: Team[] = []
let members: Member[] = []
let invites: Invite[] = []
let cooldown: number | null = null
let pickColor = 'gold'
let loading = false
let again = false
let note = ''
/** Teammates' last status, to notice when one starts playing on La Gran Serie. */
const lastLgs = new Map<string, boolean>()

export interface TeamsCtx {
  toast: (text: string) => void
  /** A teammate just joined La Gran Serie. */
  teammateOn: (name: string) => void
  /** Count for the tab (invites waiting). */
  badge: (invites: number) => void
}
let ctx: TeamsCtx

export function initTeams(c: TeamsCtx): void {
  ctx = c
  $<HTMLFormElement>('team-create').onsubmit = (e) => { e.preventDefault(); void create() }
  renderTeams()
}

const KNOWN: Record<string, Key> = {
  'That team name is taken': 'teams.err.taken',
  'Team names are 2 to 16 characters': 'teams.err.length',
  'Team names use letters': 'teams.err.chars',
  'Pick another team name': 'teams.err.word',
  'The team is full': 'teams.err.full',
  'Too many invites waiting': 'teams.err.invites',
  'That invite is gone': 'teams.err.gone',
  'Leave your team first': 'teams.err.inTeam',
  'You can join a team again in': 'teams.err.cooldown',
  'Only the team creator': 'teams.err.owner'
}
function friendly(m: string): string {
  const k = Object.keys(KNOWN).find((x) => m.includes(x))
  if (!k) return m
  const h = /in (\d+) h/.exec(m)
  return t(KNOWN[k], { h: h ? h[1] : '24' })
}

/** Reload everything (called on sign-in and on any team change from the database). */
export async function loadTeams(): Promise<void> {
  const db = chatDb()
  if (!db) {
    teams = []; members = []; invites = []; cooldown = null
    renderTeams()
    return
  }
  if (loading) { again = true; return }
  loading = true
  try {
    const [tm, mb, iv, cd] = await Promise.all([
      db.from('teams').select('*').order('created_at'),
      db.from('team_members').select('*').order('joined_at'),
      db.from('team_invites').select('*'),
      db.from('team_cooldowns').select('until')
    ])
    if (!tm.error) teams = tm.data as Team[]
    if (!mb.error) members = mb.data as Member[]
    if (!iv.error) invites = iv.data as Invite[]
    const until = (cd.data?.[0] as { until: string } | undefined)?.until
    cooldown = until && Date.parse(until) > Date.now() ? Date.parse(until) : null
    teamColors.clear()
    for (const x of teams) teamColors.set(x.id, COLORS[x.color] ?? '#AAAAAA')
  } finally {
    loading = false
  }
  renderTeams()
  renderChat()
  if (again) { again = false; void loadTeams() }
}

const profileOf = (id: string): Profile | undefined => chatPlayers().find((p) => p.id === id)
const membersOf = (team: string) => members.filter((m) => m.team === team)
export function myTeam(): Team | null {
  const me = myProfile()
  const m = me && members.find((x) => x.player === me.id)
  return (m && teams.find((x) => x.id === m.team)) || null
}

async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const db = chatDb()
  if (!db) throw new Error(t('teams.signIn'))
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(friendly(error.message))
  return data
}
async function act(b: HTMLButtonElement | null, fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
  if (b) b.disabled = true
  try {
    await fn()
    note = ok ?? ''
    if (ok) sfx.success()
    await loadTeams()
    return true
  } catch (e) {
    note = (e as Error).message
    sfx.error()
    if (b) b.disabled = false
    renderTeams()
    return false
  }
}

async function create(): Promise<void> {
  const input = $<HTMLInputElement>('team-name')
  const name = input.value.trim()
  if (!name) return
  if (await act($<HTMLButtonElement>('team-create-btn'), () => rpc('team_create', { p_name: name, p_color: pickColor }), t('teams.created', { name }))) input.value = ''
}

/** Players who could be invited: in McLauncher, not in a team, not already invited. */
function invitable(team: string): Profile[] {
  const inTeam = new Set(members.map((m) => m.player))
  const asked = new Set(invites.filter((i) => i.team === team).map((i) => i.invitee))
  const me = myProfile()?.id
  return chatPlayers().filter((p) => p.id !== me && !inTeam.has(p.id) && !asked.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
}

function swatches(current: string, attr: string): string {
  return Object.entries(COLORS).map(([id, hex]) => `<button type="button" class="swatch${id === current ? ' on' : ''}" ${attr}="${id}"
    style="--sw:${hex}" title="${esc(t(`teams.color.${id}` as Key))}" aria-label="${esc(t(`teams.color.${id}` as Key))}" aria-pressed="${id === current}"></button>`).join('')
}

function memberRow(m: Member, team: Team, mine: boolean, owner: boolean): string {
  const p = profileOf(m.player)
  if (!p) return ''
  const me = myProfile()?.id
  const isOwner = team.owner === m.player
  const kick = mine && owner && m.player !== me
    ? `<button class="btn-ghost sm danger-ghost" data-kick="${esc(m.player)}">${esc(t('teams.kick'))}</button>` : ''
  const s = statusOf(p)
  return `<li class="team-member">
    <span class="head-wrap"><img src="${headOf(p)}" alt="" width="32" height="32" />${statusDot(p)}</span>
    <span class="team-member-text"><span class="who">${esc(p.name)}${testTag(p)}${m.player === me ? ` <span class="small muted">${esc(t('teams.you'))}</span>` : ''}</span>
    <span class="state">${isOwner ? `<b class="team-owner">${esc(t('teams.owner'))}</b> · ` : ''}${esc(t(`presence.${s.activity}` as Key))}</span></span>
    ${kick}</li>`
}

function myTeamHtml(team: Team): string {
  const me = myProfile()!.id
  const owner = team.owner === me
  const list = membersOf(team.id)
  const pending = invites.filter((i) => i.team === team.id)
  const full = list.length >= MAX
  const inviteForm = owner && !full ? `<form class="team-invite" id="team-invite" autocomplete="off">
      <input class="input" id="team-invite-q" list="team-invite-list" maxlength="16" placeholder="${esc(t('teams.invitePlaceholder'))}" />
      <datalist id="team-invite-list">${invitable(team.id).map((p) => `<option value="${esc(p.name)}"></option>`).join('')}</datalist>
      <button class="btn-primary sm" type="submit"><svg><use href="#i-user-plus"/></svg><span>${esc(t('teams.invite'))}</span></button>
    </form>` : owner ? `<p class="small muted">${esc(t('teams.full'))}</p>` : ''
  const pendingHtml = pending.length ? `<h4 class="team-sub">${esc(t('teams.pending'))}</h4><ul class="req-list">${pending.map((i) => {
    const p = profileOf(i.invitee)
    return p ? `<li class="req"><img src="${headOf(p)}" alt="" width="32" height="32"><span class="req-name">${esc(p.name)}</span>
      <span class="req-actions">${owner ? `<button class="btn-ghost sm" data-uninvite="${esc(p.id)}">${esc(t('teams.cancelInvite'))}</button>` : `<span class="small muted">${esc(t('teams.invited'))}</span>`}</span></li>` : ''
  }).join('')}</ul>` : ''
  return `<div class="team-card mine" style="--team:${COLORS[team.color] ?? '#aaa'}">
    <header class="team-card-head"><i class="team-flag" aria-hidden="true"></i>
      <div><h3 class="team-name">${esc(team.name)}</h3><p class="small muted">${esc(t('teams.count', { n: list.length, max: MAX }))}</p></div>
      <div class="team-head-actions">
        <button class="btn-primary sm" id="team-chat"><svg><use href="#i-chat"/></svg><span>${esc(t('teams.chat'))}</span></button>
        <button class="btn-ghost sm danger-ghost" id="team-leave">${esc(t('teams.leave'))}</button>
      </div></header>
    <ul class="team-members">${list.map((m) => memberRow(m, team, true, owner)).join('')}</ul>
    ${inviteForm}${pendingHtml}
    ${owner ? `<h4 class="team-sub">${esc(t('teams.colorTitle'))}</h4><div class="swatches">${swatches(team.color, 'data-recolor')}</div>` : ''}
    <p class="small muted team-rules">${esc(t('teams.rulesInGame'))}</p>
  </div>`
}

/** Everything that changes. The create form itself stays put so typing isn't lost. */
export function renderTeams(): void {
  const me = myProfile()
  const page = document.getElementById('page-teams')
  if (!page || !ctx) return
  const mine = me ? myTeam() : null
  const incoming = me ? invites.filter((i) => i.invitee === me.id && !mine) : []
  ctx.badge(incoming.length)

  $('teams-sub').textContent = me ? t('teams.sub', { n: teams.length }) : t('teams.signIn')
  $('team-note').textContent = note

  // Create form: only without a team. While waiting after leaving, it says how long.
  const createBox = $('team-create-box')
  createBox.hidden = !me || !!mine
  const wait = cooldown && cooldown > Date.now() ? Math.ceil((cooldown - Date.now()) / 3_600_000) : 0
  $('team-cooldown').hidden = !wait
  $('team-cooldown').textContent = wait ? t('teams.cooldown', { h: wait }) : ''
  $<HTMLButtonElement>('team-create-btn').disabled = !!wait
  $('team-colors').innerHTML = swatches(pickColor, 'data-pick')
  $('team-colors').querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => (b.onclick = () => { pickColor = b.dataset.pick!; renderTeams() }))

  // Invites to me.
  const inv = $('team-invites')
  inv.hidden = !incoming.length
  inv.innerHTML = incoming.length ? `<h3 class="title-sm">${esc(t('teams.invites'))}</h3><ul class="req-list">${incoming.map((i) => {
    const team = teams.find((x) => x.id === i.team)
    if (!team) return ''
    const owner = team.owner ? profileOf(team.owner) : undefined
    return `<li class="req"><i class="team-flag sm" style="--team:${COLORS[team.color]}"></i>
      <span class="req-name"><b>${esc(team.name)}</b>${owner ? ` <span class="small muted">${esc(t('teams.from', { name: owner.name }))}</span>` : ''}</span>
      <span class="req-actions"><button class="btn-primary sm" data-join="${esc(team.id)}" ${wait ? 'disabled' : ''}>${esc(t('teams.accept'))}</button>
      <button class="btn-ghost sm" data-decline="${esc(team.id)}">${esc(t('teams.decline'))}</button></span></li>`
  }).join('')}</ul>` : ''
  inv.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => (b.onclick = () => void act(b, () => rpc('team_accept', { p_team: b.dataset.join }), t('teams.joined'))))
  inv.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach((b) => (b.onclick = () => void act(b, () => rpc('team_decline', { p_team: b.dataset.decline }))))

  // My team.
  const box = $('team-mine')
  box.innerHTML = mine ? myTeamHtml(mine) : ''
  if (mine) wireMine(mine)

  // Every team (public).
  const all = $('team-all')
  const others = teams.filter((x) => x.id !== mine?.id)
  $('team-all-title').hidden = !me
  all.innerHTML = !me ? '' : others.length ? others.map((team) => {
    const list = membersOf(team.id)
    return `<article class="team-card" style="--team:${COLORS[team.color] ?? '#aaa'}">
      <header class="team-card-head"><i class="team-flag" aria-hidden="true"></i><div><h3 class="team-name">${esc(team.name)}</h3>
      <p class="small muted">${esc(t('teams.count', { n: list.length, max: MAX }))}</p></div></header>
      <ul class="team-members compact">${list.map((m) => memberRow(m, team, false, false)).join('')}</ul></article>`
  }).join('') : `<p class="muted">${esc(t(mine ? 'teams.noOthers' : 'teams.none'))}</p>`
}

function wireMine(team: Team): void {
  const me = myProfile()!.id
  const chat = document.getElementById('team-chat')
  if (chat) chat.onclick = () => void openChannel(`team-${team.id}`).then(() => document.dispatchEvent(new CustomEvent('ml:open-page', { detail: 'chat' })))
  const leave = document.getElementById('team-leave') as HTMLButtonElement | null
  if (leave) leave.onclick = () => {
    // Two clicks: the first one says what leaving costs.
    if (!leave.classList.contains('armed')) {
      leave.classList.add('armed')
      leave.textContent = t(membersOf(team.id).length <= 1 ? 'teams.leaveLast' : 'teams.leaveSure')
      return
    }
    void act(leave, () => rpc('team_leave'), t('teams.left'))
  }
  document.querySelectorAll<HTMLButtonElement>('#team-mine [data-kick]').forEach((b) => (b.onclick = () => {
    if (!b.classList.contains('armed')) {
      b.classList.add('armed')
      b.textContent = t('teams.kickSure')
      return
    }
    void act(b, () => rpc('team_kick', { p_player: b.dataset.kick }))
  }))
  document.querySelectorAll<HTMLButtonElement>('#team-mine [data-uninvite]').forEach((b) => (b.onclick = () => void act(b, () => rpc('team_cancel_invite', { p_player: b.dataset.uninvite }))))
  document.querySelectorAll<HTMLButtonElement>('#team-mine [data-recolor]').forEach((b) => (b.onclick = () => {
    if (b.dataset.recolor !== team.color) void act(b, () => rpc('team_set_color', { p_color: b.dataset.recolor }))
  }))
  const form = document.getElementById('team-invite') as HTMLFormElement | null
  if (form) form.onsubmit = (e) => {
    e.preventDefault()
    const q = (document.getElementById('team-invite-q') as HTMLInputElement).value.trim().toLowerCase()
    const p = chatPlayers().find((x) => x.name.toLowerCase() === q && x.id !== me)
    if (!p) { note = t('teams.notFound'); sfx.error(); renderTeams(); return }
    void act(form.querySelector('button'), async () => {
      const r = String(await rpc('team_invite', { p_player: p.id }))
      if (r === 'member') throw new Error(t('teams.alreadyMember', { name: p.name }))
      if (r === 'already') throw new Error(t('teams.alreadyInvited', { name: p.name }))
    }, t('teams.inviteSent', { name: p.name }))
  }
}

/** Players' status changed: re-draw, and say when a teammate starts playing La Gran Serie. */
export function teamPlayersChanged(): void {
  const mine = myTeam()
  const me = myProfile()?.id
  if (mine) {
    for (const m of membersOf(mine.id)) {
      if (m.player === me) continue
      const p = profileOf(m.player)
      if (!p) continue
      const on = statusOf(p).activity === 'lgs'
      if (on && lastLgs.get(p.id) === false) ctx?.teammateOn(p.name)
      lastLgs.set(p.id, on)
    }
  }
  renderTeams()
}
