import { LOGO_SIZE, logoPixels } from '../shared/logoPixels'
import { pointer, svg } from './util'
import { sfx } from './sfx'
import { clickShoe, explodeLogo } from './secrets'

const EYES = [
  { x: 7, y: 14 },
  { x: 19, y: 14 }
]

/** Draws the Santa creeper into `host`. Eyes follow the mouse; clicking makes it fuse and blow up (see eggs.ts). */
export function mountLogo(host: HTMLElement, interactive = true): void {
  const root = svg('svg', { viewBox: `0 0 ${LOGO_SIZE} ${LOGO_SIZE}`, 'shape-rendering': 'crispEdges', class: 'creeper', 'aria-hidden': 'true' })
  for (const p of logoPixels()) svg('rect', { x: p.x, y: p.y, width: p.w, height: p.h, fill: p.c, class: `px-${p.part}` }, root)
  const glints = EYES.map((e) => svg('rect', { x: e.x + 2, y: e.y + 2, width: 2, height: 2, fill: '#3e6f37', class: 'glint' }, root))
  const flash = svg('rect', { x: 4, y: 8, width: 24, height: 24, fill: '#ffffff', opacity: 0, class: 'fuse' }, root)
  host.appendChild(root)
  if (!interactive) return

  const look = () => {
    const r = root.getBoundingClientRect()
    if (pointer.px > -9000 && r.width) {
      const dx = pointer.px - (r.left + r.width / 2)
      const dy = pointer.py - (r.top + r.height * 0.6)
      const len = Math.hypot(dx, dy) || 1
      const ox = Math.round((dx / len) * 2)
      const oy = Math.round((dy / len) * 2)
      glints.forEach((g, i) => {
        g.setAttribute('x', String(EYES[i].x + 2 + ox))
        g.setAttribute('y', String(EYES[i].y + 2 + Math.max(-2, Math.min(2, oy))))
      })
    }
    requestAnimationFrame(look)
  }
  look()

  let busy = false
  host.addEventListener('click', () => {
    if (busy) return
    if (clickShoe(host)) return
    busy = true
    sfx.hiss()
    host.classList.add('fusing')
    flash.animate([{ opacity: 0 }, { opacity: 0.85 }, { opacity: 0 }, { opacity: 0.85 }, { opacity: 0 }, { opacity: 0.9 }], {
      duration: 1400,
      easing: 'linear'
    })
    setTimeout(() => {
      host.classList.remove('fusing')
      explodeLogo(host)
      setTimeout(() => (busy = false), 500)
    }, 1450)
  })
}
