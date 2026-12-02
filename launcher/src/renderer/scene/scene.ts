import { pointer, reducedMotion } from '../util'
import { buildLandscape } from './landscape'
import { buildTree } from './tree'
import { Embers, Snow } from './particles'

export interface Scene {
  setFancy(fancy: boolean): void
  setCash(on: boolean): void
  worldSlot: HTMLElement
  playerSlot: HTMLElement
}

/** Puts the whole winter scene into `host` and runs the mouse parallax. */
export function buildScene(host: HTMLElement): Scene {
  const sky = document.createElement('div')
  sky.className = 'sky'
  sky.innerHTML = '<div class="moon"></div>'
  host.appendChild(sky)

  buildLandscape(host)

  const glow = document.createElement('div')
  glow.className = 'fireglow'
  host.appendChild(glow)

  const treeWrap = document.createElement('div')
  treeWrap.className = 'layer tree-wrap'
  treeWrap.dataset.depth = '24'
  buildTree(treeWrap)
  host.appendChild(treeWrap)

  const playerSlot = document.createElement('div')
  playerSlot.className = 'layer player-wrap'
  playerSlot.dataset.depth = '26'
  host.appendChild(playerSlot)

  const emberCanvas = document.createElement('canvas')
  emberCanvas.className = 'embers'
  host.appendChild(emberCanvas)
  const snowCanvas = document.createElement('canvas')
  snowCanvas.className = 'snow'
  host.appendChild(snowCanvas)

  const embers = new Embers(emberCanvas, 0.12)
  const snow = new Snow(snowCanvas, 220)

  // Fireplace flicker: smooth random brightness, not a strobe.
  let flick = 0.8
  setInterval(() => {
    if (reducedMotion()) return
    flick += (0.65 + Math.random() * 0.35 - flick) * 0.5
    glow.style.opacity = flick.toFixed(2)
    glow.style.transform = `scale(${(0.96 + flick * 0.06).toFixed(3)})`
  }, 120)

  const layers = [...host.querySelectorAll<HTMLElement | SVGElement>('[data-depth]')]
  const frame = () => {
    if (!reducedMotion()) {
      for (const l of layers) {
        const d = Number(l.getAttribute('data-depth'))
        l.style.transform = `translate3d(${(-pointer.x * d).toFixed(2)}px, ${(-pointer.y * d * 0.45).toFixed(2)}px, 0)`
      }
    }
    requestAnimationFrame(frame)
  }
  frame()

  // Save CPU when the window is hidden or minimized.
  document.addEventListener('visibilitychange', () => {
    snow.pause(document.hidden)
    embers.pause(document.hidden)
  })

  return {
    setFancy(fancy) {
      snow.setCount(fancy ? 220 : 80)
      embers.setRate(fancy ? 0.12 : 0.03)
      host.classList.toggle('fast', !fancy)
    },
    setCash: (on) => snow.setCash(on),
    worldSlot: host.querySelector('.world-slot') as HTMLElement,
    playerSlot
  }
}
