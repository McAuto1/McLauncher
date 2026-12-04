import { SkinViewer, IdleAnimation } from 'skinview3d'
import {
  BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, NearestFilter, SRGBColorSpace,
  SphereGeometry, TextureLoader, TorusGeometry, type Texture
} from 'three'

interface HatModel { texture: string; textureSize: [number, number]; cubes: Array<{ from: number[]; size: number[]; uv: number[] }> }

/**
 * Builds a hat item from its JSON (the same file the companion mod draws in game).
 * Head space: x -4..4 (+x = player's left), y 0..8 from the neck up, z -4..4 (+z = face). Standard Minecraft box UV.
 */
function buildHat(model: HatModel, tex: Texture): Group {
  const [tw, th] = model.textureSize
  const g = new Group()
  const mat = new MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.1, roughness: 0.9 })
  for (const c of model.cubes) {
    const [x, y, z] = c.from
    const [w, h, d] = c.size
    const [u, v] = c.uv
    const geo = new BoxGeometry(w, h, d)
    // Face order in three.js: +x, -x, +y, -y, +z, -z. Each rect is [x0, y0, width, height] in texture pixels.
    const rects: Array<[number, number, number, number]> = [
      [u + d + w, v + d, d, h],
      [u, v + d, d, h],
      [u + d, v, w, d],
      [u + d + w, v, w, d],
      [u + d, v + d, w, h],
      [u + 2 * d + w, v + d, w, h]
    ]
    const uv = geo.attributes.uv
    rects.forEach(([rx, ry, rw, rh], f) => {
      const u0 = rx / tw, u1 = (rx + rw) / tw
      const v0 = 1 - ry / th, v1 = 1 - (ry + rh) / th
      uv.setXY(f * 4 + 0, u0, v0)
      uv.setXY(f * 4 + 1, u1, v0)
      uv.setXY(f * 4 + 2, u0, v1)
      uv.setXY(f * 4 + 3, u1, v1)
    })
    uv.needsUpdate = true
    const mesh = new Mesh(geo, mat)
    mesh.position.set(x + w / 2, y + h / 2, z + d / 2)
    g.add(mesh)
  }
  return g
}

const loader = new TextureLoader()
const hatCache = new Map<string, Promise<Group | null>>()

/** Loads a hat (model JSON + texture) once; every viewer gets its own copy. */
function loadHat(modelUrl: string, base: string): Promise<Group | null> {
  if (!hatCache.has(modelUrl)) {
    hatCache.set(modelUrl, (async () => {
      try {
        const model = (await (await fetch(modelUrl)).json()) as HatModel
        const tex = await loader.loadAsync(base + model.texture)
        tex.magFilter = NearestFilter
        tex.minFilter = NearestFilter
        tex.colorSpace = SRGBColorSpace
        return buildHat(model, tex)
      } catch (e) {
        console.warn('Hat failed to load', modelUrl, e)
        return null
      }
    })())
  }
  return hatCache.get(modelUrl)!.then((g) => (g ? g.clone() : null))
}

export interface Look { cape?: string | null; hat?: string | null }

/** One 3D player. `facing`: 'tree' sways toward the tree (home); 'still' stands still, turned to show the cape (wardrobe). */
export class SkinView {
  readonly viewer: SkinViewer
  private hat: Group | null = null
  private hatUrl: string | null = null
  private capeUrl: string | null = null
  private alive = true

  constructor(slot: HTMLElement, skin: string, slim: boolean, opts: { width: number; height: number; facing: 'tree' | 'still' }) {
    const canvas = document.createElement('canvas')
    canvas.className = 'skin-canvas'
    slot.appendChild(canvas)
    this.viewer = new SkinViewer({
      canvas,
      width: opts.width,
      height: opts.height,
      skin,
      model: slim ? 'slim' : 'default',
      zoom: 0.78,
      fov: 40,
      animation: opts.facing === 'still' ? null : new IdleAnimation()
    } as never)
    const v = this.viewer
    v.autoRotate = false
    v.controls.enableZoom = false
    v.controls.enablePan = false
    v.globalLight.intensity = 2.2
    v.cameraLight.intensity = 0.6
    // Home: a gentle sway so the face stays visible. Wardrobe: still, three-quarters from behind so the cape
    // and the face both show. Dragging orbits either way.
    if (opts.facing === 'still') {
      v.playerWrapper.rotation.y = Math.PI * 0.78
      return
    }
    const sway = (t: number) => {
      if (!this.alive) return
      v.playerWrapper.rotation.y = -0.45 + Math.sin(t / 2600) * 0.35
      requestAnimationFrame(sway)
    }
    requestAnimationFrame(sway)
  }

  /** Cape texture URL and hat model URL (null = none). `base` is the folder hat textures are relative to. */
  async setLook(look: Look, base: string): Promise<void> {
    const cape = look.cape ?? null
    if (cape !== this.capeUrl) {
      this.capeUrl = cape
      if (cape) await this.viewer.loadCape(cape).catch(() => this.viewer.resetCape())
      else this.viewer.resetCape()
    }
    const hat = look.hat ?? null
    if (hat !== this.hatUrl) {
      this.hatUrl = hat
      if (this.hat) this.viewer.playerObject.skin.head.remove(this.hat)
      this.hat = null
      const g = hat ? await loadHat(hat, base) : null
      if (!this.alive || this.hatUrl !== hat) return
      this.hat = g
      if (g) this.viewer.playerObject.skin.head.add(g)
    }
  }

  pause(p: boolean): void { this.viewer.renderPaused = p }

  dispose(): void {
    this.alive = false
    this.viewer.dispose()
    this.viewer.canvas.remove()
  }
}

// ---- the player on the home scene ----
let home: SkinView | null = null
let homeLook: Look = {}
let lookBase = ''

export function showSkin(slot: HTMLElement, skin: string | undefined, slim: boolean | undefined): void {
  hideSkin(slot)
  if (!skin) return
  home = new SkinView(slot, skin, !!slim, { width: 220, height: 320, facing: 'tree' })
  home.setLook(homeLook, lookBase)
}

export function hideSkin(slot: HTMLElement): void {
  home?.dispose()
  home = null
  slot.innerHTML = ''
}

export function pauseSkin(p: boolean): void { home?.pause(p) }

/** What the home player wears. */
export function setHomeLook(look: Look, base: string): void {
  homeLook = look
  lookBase = base
  home?.setLook(look, base)
}
