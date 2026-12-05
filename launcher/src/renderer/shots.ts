import { chatDb, myProfile, postImage, shareTargets } from './chat'
import { $, esc } from './util'
import { lang, t } from './i18n'
import { sfx } from './sfx'

/**
 * Screenshots tab: the game's screenshots (F2), newest first. Post one to #builds or the team chat.
 * The companion mod notes which ones were taken with F3 open or on the death screen (coordinates on screen):
 * those ask twice before going to #builds, where everyone would see where you are.
 */
interface Shot { name: string; at: number; size: number; f3: boolean; death: boolean }

const ml = window.ml
let shots: Shot[] = []
let open: string | null = null
let caption = ''
let busy = false
let warned = ''
let note = ''
const SHOW = 60

export interface ShotsCtx { toast: (text: string) => void; openChannel: (id: string) => void }
let ctx: ShotsCtx

export function initShots(c: ShotsCtx): void {
  ctx = c
  $('btn-shots-folder').onclick = () => void ml.shotsFolder()
}

export async function loadShots(): Promise<void> {
  shots = await ml.shots()
  render()
}

const dateFmt = () => new Intl.DateTimeFormat(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const src = (name: string) => `mlmedia://shots/${encodeURIComponent(name)}`

function render(): void {
  const grid = $('shots-grid')
  $('shots-sub').textContent = shots.length ? t('shots.sub', { n: shots.length }) : t('shots.none')
  const fmt = dateFmt()
  grid.innerHTML = shots.slice(0, SHOW).map((s) => {
    const flag = s.f3 || s.death
    const isOpen = open === s.name
    return `<figure class="shot${isOpen ? ' open' : ''}" data-name="${esc(s.name)}">
      <button class="shot-img" data-pick="${esc(s.name)}" aria-expanded="${isOpen}"><img src="${src(s.name)}" alt="" loading="lazy" />
        ${flag ? `<span class="shot-flag" title="${esc(t(s.f3 ? 'shots.f3' : 'shots.death'))}">${esc(t(s.f3 ? 'shots.f3Tag' : 'shots.deathTag'))}</span>` : ''}</button>
      <figcaption>${esc(fmt.format(new Date(s.at)))}</figcaption>
      ${isOpen ? panel(s) : ''}
    </figure>`
  }).join('')
  wire()
}

function panel(s: Shot): string {
  const signedIn = !!myProfile()
  const targets = signedIn ? shareTargets() : []
  const risky = s.f3 || s.death
  return `<div class="shot-panel">
    <div class="row gap wrap">
      <button class="btn-ghost sm" data-open-file>${esc(t('shots.openFile'))}</button>
      <button class="btn-ghost sm" data-show>${esc(t('shots.show'))}</button>
      <button class="btn-ghost sm danger-ghost" data-trash>${esc(t('shots.trash'))}</button>
    </div>
    ${signedIn ? `<input class="input" id="shot-caption" maxlength="300" placeholder="${esc(t('shots.caption'))}" value="${esc(caption)}" />
    <div class="row gap wrap">${targets.map((x) => `<button class="btn-primary sm" data-post="${esc(x.id)}" ${busy ? 'disabled' : ''}>${esc(t('shots.postTo', { where: x.team ? x.name : '#' + x.name }))}</button>`).join('')}</div>
    ${risky ? `<p class="small shot-warn">${esc(t(s.f3 ? 'shots.f3' : 'shots.death'))}</p>` : ''}` : `<p class="small muted">${esc(t('shots.signIn'))}</p>`}
    <p class="small" id="shot-note" role="status">${esc(note)}</p>
  </div>`
}

function wire(): void {
  const grid = $('shots-grid')
  grid.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => (b.onclick = () => {
    open = open === b.dataset.pick ? null : b.dataset.pick!
    warned = ''
    note = ''
    render()
  }))
  const s = shots.find((x) => x.name === open)
  if (!s) return
  const fig = grid.querySelector<HTMLElement>(`figure.open`)!
  fig.querySelector<HTMLButtonElement>('[data-open-file]')!.onclick = () => void ml.shotOpen(s.name)
  fig.querySelector<HTMLButtonElement>('[data-show]')!.onclick = () => void ml.shotShow(s.name)
  const trash = fig.querySelector<HTMLButtonElement>('[data-trash]')!
  trash.onclick = async () => {
    if (!trash.classList.contains('armed')) {
      trash.classList.add('armed')
      trash.textContent = t('shots.trashSure')
      return
    }
    const r = await ml.shotTrash(s.name)
    if (!r.ok) { ctx.toast(r.error); return }
    open = null
    await loadShots()
  }
  const cap = fig.querySelector<HTMLInputElement>('#shot-caption')
  if (cap) cap.oninput = () => (caption = cap.value)
  fig.querySelectorAll<HTMLButtonElement>('[data-post]').forEach((b) => (b.onclick = () => void post(s, b.dataset.post!)))
}

async function post(s: Shot, channel: string): Promise<void> {
  const db = chatDb()
  const me = myProfile()
  if (!db || !me || busy) return
  // Coordinates on screen and #builds (everyone): ask once more first. The team chat is fine.
  if ((s.f3 || s.death) && channel === 'builds' && warned !== s.name) {
    warned = s.name
    note = t('shots.sureBuilds')
    sfx.error()
    render()
    return
  }
  busy = true
  note = t('shots.posting')
  render()
  try {
    const jpeg = await ml.shotJpeg(s.name)
    if (!jpeg.ok) throw new Error(jpeg.error)
    const path = `${me.id}/${crypto.randomUUID()}.jpg`
    const up = await db.storage.from('shots').upload(path, new Blob([jpeg.data], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })
    if (up.error) throw new Error(up.error.message)
    const err = await postImage(channel, path, caption.trim() || t('shots.defaultCaption'))
    if (err) throw new Error(err)
    caption = ''
    note = ''
    open = null
    sfx.success()
    ctx.openChannel(channel)
  } catch (e) {
    note = (e as Error).message
    sfx.error()
  } finally {
    busy = false
    render()
  }
}
