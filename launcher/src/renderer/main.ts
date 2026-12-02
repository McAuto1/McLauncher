import '@fontsource/press-start-2p'
import './style.css'
import type { Api } from '../preload'
import type { Account, Content, LaunchStep, ServerStatus, Settings } from '../shared/config'

declare global { interface Window { ml: Api } }
const ml = window.ml
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const head = (who: string, size = 32) => `https://mc-heads.net/avatar/${encodeURIComponent(who)}/${size}`
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

let account: Account | null = null
let content: Content
let settings: Settings
let status: ServerStatus | null = null

// ---------- decorations ----------
const BULBS = ['#e2484a', '#ffd76a', '#3fae6a', '#8fd8ff']
for (let i = 0; i < 26; i++) {
  const b = document.createElement('i')
  b.className = 'bulb'
  b.style.background = BULBS[i % BULBS.length]
  $('lights').appendChild(b)
}

const canvas = $<HTMLCanvasElement>('snow')
const ctx = canvas.getContext('2d')!
const flakes = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2, s: 0.0006 + Math.random() * 0.0012, d: Math.random() * 6 }))
function snow(t: number): void {
  canvas.width = innerWidth
  canvas.height = innerHeight
  if (settings?.snow !== false) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)'
    for (const f of flakes) {
      f.y += f.s
      if (f.y > 1) { f.y = -0.02; f.x = Math.random() }
      ctx.beginPath()
      ctx.arc((f.x + Math.sin(t / 2000 + f.d) * 0.01) * canvas.width, f.y * canvas.height, f.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  requestAnimationFrame(snow)
}
requestAnimationFrame(snow)

// ---------- navigation ----------
document.querySelectorAll<HTMLButtonElement>('.nav button').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b === btn))
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('hidden', p.id !== `page-${btn.dataset.page}`))
  }
})
$('btn-min').onclick = () => ml.minimize()
$('btn-close').onclick = () => ml.close()

// ---------- account ----------
function showAccount(a: Account | null): void {
  account = a
  $('login').classList.toggle('hidden', !!a)
  $('account-name').textContent = a ? a.name : 'Not signed in'
  const img = $<HTMLImageElement>('account-head')
  img.hidden = !a
  if (a) img.src = head(a.uuid, 34)
}

$('btn-login').onclick = async () => {
  $('login-error').textContent = ''
  const btn = $<HTMLButtonElement>('btn-login')
  btn.disabled = true
  const res = await ml.login()
  btn.disabled = false
  if (res.ok) showAccount(res.account)
  else $('login-error').textContent = res.error
}
$('btn-logout').onclick = async () => { await ml.logout(); showAccount(null) }

// ---------- home ----------
function countdown(christmas: string): void {
  const days = Math.ceil((new Date(christmas).getTime() - Date.now()) / 86_400_000)
  $('countdown').textContent = days > 1 ? `${days} days to Christmas` : days === 1 ? 'Christmas is tomorrow' : 'Merry Christmas'
}

function todayNumber(): number {
  const d = new Date()
  return d.getMonth() === 11 ? d.getDate() : 0
}

async function refreshStatus(): Promise<void> {
  const s: ServerStatus = await ml.status()
  status = s
  $('status-dot').classList.toggle('on', s.online)
  $('status-text').textContent = s.online
    ? `Online · ${s.players}/${s.max} · ${s.pingMs} ms`
    : 'Server offline'
  const heads = $('home-heads')
  heads.innerHTML = s.names.length
    ? s.names.map((n) => `<span class="head" title="${esc(n)}"><img src="${head(n, 30)}" alt="${esc(n)}"></span>`).join('')
    : '<span class="muted">Nobody yet</span>'
  renderFriends()
}

function renderHome(): void {
  const today = content.advent.find((a) => a.day === todayNumber())
  $('today-advent').textContent = today ? `Day ${today.day}: ${today.title}` : 'Nothing today'
  $('hero-season').textContent = content.season
  $('news').innerHTML = content.news.map((n) => `<div>${esc(n)}</div>`).join('')
}

// ---------- advent ----------
function renderAdvent(): void {
  const today = todayNumber()
  $('advent-day').textContent = today ? `Day ${today} of 24` : 'Starts December 1'
  const grid = $('advent')
  grid.innerHTML = ''
  for (let d = 1; d <= 24; d++) {
    const door = document.createElement('button')
    const state = d < today ? 'past' : d === today ? 'today' : 'locked'
    door.className = `glass door ${state}${d === 24 ? ' big' : ''}`
    const icon = state === 'past' ? '\u2713' : state === 'today' || d === 24 ? '\u2605' : '\u2744'
    door.innerHTML = `${d}<span class="ico">${icon}</span>`
    door.onclick = () => {
      const entry = content.advent.find((a) => a.day === d)
      const box = $('advent-detail')
      if (d > today) box.innerHTML = `<span class="muted">Door ${d} opens on December ${d}.</span>`
      else if (entry) box.innerHTML = `<b>Day ${d}: ${esc(entry.title)}</b><div class="muted">${esc(entry.detail ?? '')}</div>`
      else box.innerHTML = `<span class="muted">Nothing behind door ${d}.</span>`
    }
    grid.appendChild(door)
  }
}

// ---------- friends ----------
function renderFriends(): void {
  const online = new Set(status?.names ?? [])
  const all = [...new Set([...(status?.names ?? []), ...content.friends])].filter((n) => n !== account?.name)
  $('friends-count').textContent = `Friends · ${online.size} online`
  $('friends-list').innerHTML = all.length
    ? all.map((n) => `<div class="friend${online.has(n) ? '' : ' off'}"><span class="head"><img src="${head(n, 30)}" alt=""></span><span class="name">${esc(n)}</span><span class="small">${online.has(n) ? 'Online' : 'Offline'}</span></div>`).join('')
    : '<span class="muted">Add your friends to content.json</span>'
  $('santa-note').textContent = content.secretSanta.note
}

// ---------- settings ----------
function renderSettings(): void {
  const ram = $<HTMLInputElement>('ram')
  ram.value = String(settings.ramMb)
  $('ram-out').textContent = `${(settings.ramMb / 1024).toFixed(1)} GB`
  $<HTMLInputElement>('close-on-launch').checked = settings.closeOnLaunch
  $<HTMLInputElement>('snow-toggle').checked = settings.snow
}
function saveSettings(): void {
  settings = {
    ramMb: Number($<HTMLInputElement>('ram').value),
    closeOnLaunch: $<HTMLInputElement>('close-on-launch').checked,
    snow: $<HTMLInputElement>('snow-toggle').checked
  }
  renderSettings()
  ml.setSettings(settings)
}
;['ram', 'close-on-launch', 'snow-toggle'].forEach((id) => ($(id).oninput = saveSettings))
$('btn-folder').onclick = () => ml.openFolder()

// ---------- launch ----------
const TIPS = ['Snowballs do 0 damage. Still worth it.', 'Gifts go under the spawn tree.', 'Be nice to the snow golems.']
const steps = new Map<string, LaunchStep>()
function renderSteps(): void {
  $('steps').innerHTML = [...steps.values()].map((s) => `<li class="${s.state}">${esc(s.label)}</li>`).join('')
}
ml.onStep((s: LaunchStep) => { steps.set(s.id, s); renderSteps() })
ml.onProgress((p: number) => { $('bar-fill').style.width = `${p}%` })
ml.onStarted(() => {
  $('launch-title').textContent = 'Have fun!'
  $('bar-fill').style.width = '100%'
  setTimeout(() => $('launching').classList.add('hidden'), 2500)
})
ml.onClosed(() => { $<HTMLButtonElement>('btn-play').disabled = false; $('btn-play').textContent = 'PLAY' })

$('btn-play').onclick = async () => {
  if (!account) return showAccount(null)
  const play = $<HTMLButtonElement>('btn-play')
  play.disabled = true
  play.textContent = 'PLAYING'
  steps.clear()
  renderSteps()
  $('launch-title').textContent = 'Getting ready…'
  $('launch-error').textContent = ''
  $('btn-dismiss').classList.add('hidden')
  $('bar-fill').style.width = '0'
  $('tip').textContent = `Tip: ${TIPS[Math.floor(Math.random() * TIPS.length)]}`
  $('launching').classList.remove('hidden')
  const res = await ml.launch()
  if (!res.ok) {
    $('launch-title').textContent = "Couldn't start"
    $('launch-error').textContent = res.error
    $('btn-dismiss').classList.remove('hidden')
    play.disabled = false
    play.textContent = 'PLAY'
  }
}
$('btn-dismiss').onclick = () => $('launching').classList.add('hidden')

ml.onUpdate(() => $('update-toast').classList.remove('hidden'))
$('btn-update').onclick = () => ml.installUpdate()

// ---------- start ----------
async function init(): Promise<void> {
  const cfg = await ml.config()
  $('server-name').textContent = cfg.serverName
  $('hero-title').textContent = cfg.serverName
  $('version-line').textContent = `${cfg.minecraft} · Fabric ${cfg.fabricLoader} · McLauncher ${cfg.version}`
  countdown(cfg.christmas)
  settings = await ml.getSettings()
  renderSettings()
  content = await ml.content()
  renderHome()
  renderAdvent()
  renderFriends()
  showAccount(await ml.restore())
  refreshStatus()
  setInterval(refreshStatus, 30_000)
}
init()
