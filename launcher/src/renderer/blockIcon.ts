import { rng, svg } from './util'

/** A snowy grass block in pixel art: the server's icon in the rail, like the game icons in the real launcher. */
export function mountBlockIcon(host: HTMLElement): void {
  const r = rng(25)
  const root = svg('svg', { viewBox: '0 0 16 16', 'shape-rendering': 'crispEdges', class: 'block-icon', 'aria-hidden': 'true' })
  const dirt = ['#866043', '#79553a', '#96704f', '#6c4b33']
  const snow = ['#ffffff', '#f2f6fb', '#e4ebf4']
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      // Snow cap 4-5 px deep with uneven drips, dirt below.
      const drip = 4 + ((x * 7 + 3) % 5 === 0 ? 2 : (x * 3) % 4 === 0 ? 1 : 0)
      const c = y < drip ? snow[Math.floor(r() * snow.length)] : dirt[Math.floor(r() * dirt.length)]
      svg('rect', { x, y, width: 1, height: 1, fill: c }, root)
    }
  }
  // Edge shading so it reads as a block.
  svg('rect', { x: 0, y: 15, width: 16, height: 1, fill: '#000', opacity: 0.25 }, root)
  svg('rect', { x: 15, y: 0, width: 1, height: 16, fill: '#000', opacity: 0.18 }, root)
  host.appendChild(root)
}
