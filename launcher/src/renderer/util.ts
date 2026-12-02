export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const SVG_NS = 'http://www.w3.org/2000/svg'

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  parent?.appendChild(el)
  return el
}

/** Deterministic random numbers so the scene looks the same on every start. */
export function rng(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
}

export const head = (who: string, size = 32) => `https://mc-heads.net/avatar/${encodeURIComponent(who)}/${size}`

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Mouse position in -1..1 over the window, smoothed. Read by parallax, snow, and the logo. */
export const pointer = { x: 0, y: 0, px: -9999, py: -9999, tx: 0, ty: 0 }
addEventListener('pointermove', (e) => {
  pointer.tx = (e.clientX / innerWidth) * 2 - 1
  pointer.ty = (e.clientY / innerHeight) * 2 - 1
  pointer.px = e.clientX
  pointer.py = e.clientY
})
document.addEventListener('pointerleave', () => { pointer.px = pointer.py = -9999 })
;(function ease() {
  pointer.x += (pointer.tx - pointer.x) * 0.06
  pointer.y += (pointer.ty - pointer.y) * 0.06
  requestAnimationFrame(ease)
})()
