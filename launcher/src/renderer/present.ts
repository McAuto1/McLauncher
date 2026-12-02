import type { CaseType } from '../shared/config'

/**
 * A wrapped present, drawn smooth (not pixel art: it's decoration, not a Minecraft block).
 * Three-quarter view: box with a lid that overhangs, paper pattern, a ribbon that crosses on the lid, a bow with tails.
 * Used by the advent calendar, the case opening and the presents under the tree. Art space is 100 x 100.
 */
export type Wrap = 'dots' | 'stripes' | 'stars' | 'flakes' | 'plain'
export interface PresentLook { a: string; b: string; ribbon: string; wrap: Wrap }

let uid = 0

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** k > 0 mixes toward white, k < 0 toward black. */
export function shade(hex: string, k: number): string {
  const t = k < 0 ? 0 : 255
  const p = Math.abs(k)
  return `#${rgb(hex).map((c) => Math.round(c + (t - c) * p).toString(16).padStart(2, '0')).join('')}`
}
const mix = (x: string, y: string, k: number) => {
  const a = rgb(x)
  const b = rgb(y)
  return `#${a.map((c, i) => Math.round(c + (b[i] - c) * k).toString(16).padStart(2, '0')).join('')}`
}
const luma = (hex: string) => {
  const [r, g, b] = rgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

/** Each kind of advent case has its own paper and ribbon. They all get the same care: none is made to stand out. */
const CASE_LOOK: Record<string, Pick<PresentLook, 'ribbon' | 'wrap'>> = {
  weekday: { ribbon: '#c8323c', wrap: 'dots' },
  saturday: { ribbon: '#f4f7fb', wrap: 'stripes' },
  sunday: { ribbon: '#f2cf6b', wrap: 'stars' },
  special: { ribbon: '#b8262f', wrap: 'flakes' }
}
export function caseLook(c: CaseType | undefined): PresentLook {
  if (!c) return { a: '#8fa6c8', b: '#53698f', ribbon: '#c8323c', wrap: 'plain' }
  return { a: c.colors[0], b: c.colors[1], ...(CASE_LOOK[c.when] ?? CASE_LOOK.weekday) }
}

function wrapPattern(id: string, wrap: Wrap, ink: string): string {
  switch (wrap) {
    case 'dots':
      return `<pattern id="${id}" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.3" fill="${ink}"/><circle cx="7" cy="7" r="0.9" fill="${ink}"/></pattern>`
    case 'stripes':
      return `<pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="2.4" height="7" fill="${ink}"/></pattern>`
    case 'stars':
      return `<pattern id="${id}" width="14" height="13" patternUnits="userSpaceOnUse"><path d="M4 1.2l.9 2 2.2.2-1.7 1.4.5 2.1L4 5.8 2.1 6.9l.5-2.1L.9 3.4l2.2-.2z" fill="${ink}"/><circle cx="11" cy="9.5" r=".8" fill="${ink}"/></pattern>`
    case 'flakes':
      return `<pattern id="${id}" width="15" height="15" patternUnits="userSpaceOnUse"><g stroke="${ink}" stroke-width=".8" stroke-linecap="round"><path d="M4.5 1.5v6M1.9 3l5.2 3M1.9 6l5.2-3"/><path d="M11.5 9v4.4M9.6 10.1l3.8 2.2M9.6 12.3l3.8-2.2"/></g></pattern>`
    default:
      return ''
  }
}

/** The inside of an <svg viewBox="0 0 100 100"> (or a <g> scaled into place). */
export function presentMarkup(look: PresentLook): string {
  const id = `pr${++uid}`
  const { a, b, ribbon, wrap } = look
  const light = luma(a) > 0.72
  const ink = light ? shade(b, -0.1) : shade(a, 0.45)
  const inkOp = light ? 0.28 : 0.22
  const rDark = shade(ribbon, -0.32)
  const rLight = shade(ribbon, 0.35)
  const side = shade(b, -0.28)
  const lidSide = shade(b, -0.38)
  const lidTop = shade(mix(a, b, 0.1), 0.16)
  const pat = wrapPattern(`${id}p`, wrap, ink)
  const paper = (shape: string) => (pat ? shape.replace('/>', ` fill="url(#${id}p)" opacity="${inkOp}"/>`) : '')

  const front = '<rect x="12" y="46" width="56" height="44" rx="1.5"/>'
  const sideFace = '<polygon points="68,46 86,38 86,82 68,90"/>'
  const lidFront = '<rect x="8" y="34" width="64" height="14" rx="1.6"/>'
  const lidSideFace = '<polygon points="72,34 90,26 90,40 72,48"/>'
  const lidTopFace = '<polygon points="8,34 26,26 90,26 72,34"/>'

  return `<defs>
      <linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(a, 0.06)}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <linearGradient id="${id}l" x1="0" y1="0" x2="1" y2="0.6"><stop offset="0" stop-color="${shade(a, 0.12)}"/><stop offset="1" stop-color="${mix(a, b, 0.7)}"/></linearGradient>
      <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${rLight}"/><stop offset=".45" stop-color="${ribbon}"/><stop offset="1" stop-color="${rDark}"/></linearGradient>
      <linearGradient id="${id}rv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ribbon}"/><stop offset="1" stop-color="${shade(ribbon, -0.18)}"/></linearGradient>
      <radialGradient id="${id}k" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="${rLight}"/><stop offset="1" stop-color="${rDark}"/></radialGradient>
      ${pat}
    </defs>
    <ellipse cx="50" cy="92" rx="42" ry="5" fill="#000" opacity=".32"/>
    <g fill="url(#${id}f)">${front}</g>${paper(front)}
    <g fill="${side}">${sideFace}</g>${paper(sideFace)}
    <rect x="12" y="46" width="7" height="44" fill="#fff" opacity=".1"/>
    <polygon points="12,48 68,48 86,40 86,44 68,53 12,53" fill="#000" opacity=".2"/>
    <rect x="35" y="48" width="10" height="42" fill="url(#${id}rv)"/>
    <polygon points="75,42.9 79,41.1 79,85.1 75,86.9" fill="${rDark}"/>
    <g fill="${lidTop}">${lidTopFace}</g>${paper(lidTopFace)}
    <g fill="url(#${id}l)">${lidFront}</g>${paper(lidFront)}
    <g fill="${lidSide}">${lidSideFace}</g>${paper(lidSideFace)}
    <rect x="8" y="34" width="64" height="1.6" rx=".8" fill="#fff" opacity=".35"/>
    <polygon points="15.2,30.8 79.2,30.8 82.8,29.2 18.8,29.2" fill="${shade(ribbon, -0.08)}"/>
    <polygon points="35,34 45,34 63,26 53,26" fill="${ribbon}"/>
    <rect x="35" y="34" width="10" height="14" fill="url(#${id}r)"/>
    <polygon points="79,30.9 83,29.1 83,43.1 79,44.9" fill="${rDark}"/>
    <path d="M47.2 31.5C45 37 41.5 41 37.5 45.5l4.6 1.4c2.6-4.6 5-9 6.4-14.6z" fill="url(#${id}r)"/>
    <path d="M50.8 31.5C53 37 56.6 40.6 61 44.4l-4.2 2.2c-2.8-4.4-5-8.8-6.3-14.4z" fill="${shade(ribbon, -0.15)}"/>
    <path d="M49 29.5C40 17 26.5 19 30.5 27.5c2.4 5 11 5.2 18.5 2z" fill="url(#${id}r)"/>
    <path d="M49 29.5C58 17 71.5 19 67.5 27.5c-2.4 5-11 5.2-18.5 2z" fill="${shade(ribbon, -0.1)}"/>
    <path d="M48 29C41.5 22.5 35.5 22.5 35.6 26c.1 2.2 5.2 3.6 12.4 3z" fill="${rDark}" opacity=".55"/>
    <path d="M50 29C56.5 22.5 62.5 22.5 62.4 26c-.1 2.2-5.2 3.6-12.4 3z" fill="${rDark}" opacity=".55"/>
    <path d="M33 23.5c3-2.6 7-2.4 10 .2" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" opacity=".45"/>
    <ellipse cx="49" cy="29.6" rx="4.4" ry="3.6" fill="url(#${id}k)"/>
    <ellipse cx="47.8" cy="28.5" rx="1.5" ry="1" fill="#fff" opacity=".5"/>`
}

export function presentSvg(look: PresentLook, opts: { size?: number; cls?: string; label?: string } = {}): string {
  const size = opts.size ?? 64
  const a11y = opts.label ? `role="img" aria-label="${opts.label.replace(/"/g, '&quot;')}"` : 'aria-hidden="true"'
  return `<svg class="present ${opts.cls ?? ''}" viewBox="0 14 100 84" width="${size}" height="${Math.round(size * 0.84)}" ${a11y}>${presentMarkup(look)}</svg>`
}
