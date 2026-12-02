import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Material,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  PointLight,
  SRGBColorSpace,
  Scene,
  Sprite,
  SpriteMaterial,
  Texture,
  WebGLRenderer
} from 'three'
import { reducedMotion, rng } from '../util'

/*
  The optional 3D village: a floating snowy island with houses, slowly turning behind the big tree.
  Loaded on demand by main.ts and only on Fancy graphics. To remove it for good, delete this file
  and the dynamic import in main.ts; the painted scene does not depend on it.
*/

type Px = (x: number, y: number, c: string) => void

const disposables: { dispose(): void }[] = []

function tex(seed: number, draw: (px: Px, r: () => number) => void): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 16
  const g = c.getContext('2d')!
  const r = rng(seed)
  draw((x, y, col) => {
    g.fillStyle = col
    g.fillRect(x, y, 1, 1)
  }, r)
  const t = new CanvasTexture(c)
  t.magFilter = NearestFilter
  t.minFilter = NearestFilter
  t.colorSpace = SRGBColorSpace
  disposables.push(t)
  return t
}

const pick = (r: () => number, list: string[]) => list[Math.floor(r() * list.length)]
const fill = (list: string[]) => (px: Px, r: () => number) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, pick(r, list))
}

const SNOW = ['#ffffff', '#f3f7fc', '#e6eef8', '#dde7f3']
const DIRT = ['#866043', '#79553a', '#96704f', '#6c4b33']
const STONE = ['#7f7f7f', '#747474', '#8a8a8a', '#6a6a6a']

function textures() {
  const snowTop = tex(1, fill(SNOW))
  const snowSide = tex(2, (px, r) => {
    for (let x = 0; x < 16; x++) {
      const drip = 3 + Math.floor(r() * 3)
      for (let y = 0; y < 16; y++) px(x, y, y < drip ? pick(r, SNOW) : pick(r, DIRT))
    }
  })
  const dirt = tex(3, fill(DIRT))
  const stone = tex(4, fill(STONE))
  const cobble = tex(5, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, (x * 5 + y * 3) % 7 === 0 || (x + y * 2) % 9 === 0 ? '#4f4f4f' : pick(r, STONE))
  })
  const logSide = tex(6, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, x % 4 === 0 ? '#3b2716' : pick(r, ['#5a3d22', '#523720', '#634328']))
  })
  const logTop = tex(7, (px, r) => {
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))
        px(x, y, d > 6.5 ? '#3b2716' : Math.floor(d) % 2 ? '#a07a4c' : pick(r, ['#8c6a40', '#94713f']))
      }
  })
  const planks = tex(8, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y % 4 === 3 || (y < 4 && x === 11) || (y >= 8 && y < 12 && x === 4) ? '#4a3220' : pick(r, ['#73532f', '#6b4c2b', '#7a5934']))
  })
  const roofSide = tex(9, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y < 4 ? pick(r, SNOW) : y % 4 === 3 ? '#2a1b10' : pick(r, ['#45301c', '#3e2b19', '#4d3520']))
  })
  const leaves = tex(10, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, r() < 0.16 ? '#0c2614' : pick(r, ['#2c5a35', '#24502e', '#336640', '#1f472a']))
  })
  const leavesSnow = tex(11, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, r() < 0.7 ? pick(r, SNOW) : pick(r, ['#2c5a35', '#24502e']))
  })
  const leavesSide = tex(12, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y < 3 && r() < 0.8 ? pick(r, SNOW) : r() < 0.16 ? '#0c2614' : pick(r, ['#2c5a35', '#24502e', '#336640']))
  })
  const win = tex(13, (px, r) => {
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const frame = x < 2 || x > 13 || y < 2 || y > 13 || x === 7 || x === 8 || y === 7 || y === 8
        px(x, y, frame ? '#4a3220' : pick(r, ['#ffd36b', '#ffc24a', '#ffe08f']))
      }
  })
  const path = tex(14, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, pick(r, ['#c9cdd6', '#b8bcc6', '#d8dce4', '#a9aeb9']))
  })
  const ice = tex(15, (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, (x + y) % 11 === 0 ? '#e6f4ff' : pick(r, ['#8fbfe8', '#9ccaf0', '#84b5e0']))
  })
  return { snowTop, snowSide, dirt, stone, cobble, logSide, logTop, planks, roofSide, leaves, leavesSnow, leavesSide, win, path, ice }
}

/** Box face order in three.js: +x, -x, +y, -y, +z, -z. */
function blockMaterials(t: ReturnType<typeof textures>): Record<string, Material | Material[]> {
  const lam = (map: Texture) => {
    const m = new MeshLambertMaterial({ map })
    disposables.push(m)
    return m
  }
  const side = (s: Texture, top: Texture, bottom: Texture = s) => {
    const sm = lam(s)
    return [sm, sm, lam(top), lam(bottom), sm, sm]
  }
  const glow = new MeshBasicMaterial({ map: t.win })
  disposables.push(glow)
  return {
    grass: side(t.snowSide, t.snowTop, t.dirt),
    dirt: lam(t.dirt),
    stone: lam(t.stone),
    cobble: lam(t.cobble),
    log: side(t.logSide, t.logTop),
    planks: lam(t.planks),
    roof: side(t.roofSide, t.snowTop, t.planks),
    leaves: side(t.leavesSide, t.leavesSnow, t.leaves),
    window: glow,
    path: side(t.snowSide, t.path, t.dirt),
    ice: lam(t.ice),
    snow: lam(t.snowTop)
  }
}

interface Chimney { x: number; y: number; z: number }

function buildVillage(r: () => number) {
  const blocks = new Map<string, string>()
  const set = (x: number, y: number, z: number, type: string) => blocks.set(`${x},${y},${z}`, type)
  const get = (x: number, y: number, z: number) => blocks.get(`${x},${y},${z}`)
  const R = 13

  // Floating island: flat snowy top, rough edge, rocky underside tapering to a point.
  const edge = Array.from({ length: 24 }, () => r() * 1.6)
  for (let x = -R - 1; x <= R + 1; x++) {
    for (let z = -R - 1; z <= R + 1; z++) {
      const a = Math.atan2(z, x)
      const wob = edge[Math.floor(((a + Math.PI) / (Math.PI * 2)) * 24) % 24]
      const d = Math.hypot(x, z) + wob
      if (d > R) continue
      const depth = Math.floor((R - d) * 0.75 + r() * 2) + 2
      for (let y = -depth; y <= 0; y++) set(x, y, z, y === 0 ? 'grass' : y > -3 ? 'dirt' : 'stone')
    }
  }

  // Frozen pond.
  for (let x = 4; x <= 8; x++) for (let z = 3; z <= 6; z++) if (Math.hypot(x - 6, (z - 4.5) * 1.3) < 2.6) set(x, 0, z, 'ice')

  // Paths from the plaza to each house.
  const path = (x1: number, z1: number, x2: number, z2: number) => {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(z2 - z1))
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x1 + ((x2 - x1) * i) / n)
      const z = Math.round(z1 + ((z2 - z1) * i) / n)
      if (get(x, 0, z) === 'grass') set(x, 0, z, 'path')
    }
  }

  const chimneys: Chimney[] = []
  const windows: [number, number, number][] = []
  const house = (x0: number, z0: number, w: number, d: number, h: number) => {
    for (let x = x0; x < x0 + w; x++) {
      for (let z = z0; z < z0 + d; z++) {
        set(x, 0, z, 'cobble')
        const wall = x === x0 || x === x0 + w - 1 || z === z0 || z === z0 + d - 1
        if (!wall) continue
        const corner = (x === x0 || x === x0 + w - 1) && (z === z0 || z === z0 + d - 1)
        for (let y = 1; y <= h; y++) {
          const mid = y === 2 && !corner && ((x - x0) % 2 === 1 || (z - z0) % 2 === 1)
          set(x, y, z, corner ? 'log' : mid ? 'window' : 'planks')
          if (mid) windows.push([x, y, z])
        }
      }
    }
    // Stepped roof along x, with snow on every step; gables filled with planks.
    const steps = Math.ceil(d / 2)
    for (let k = 0; k <= steps; k++) {
      const y = h + 1 + k
      for (let x = x0 - 1; x <= x0 + w; x++) {
        for (const z of [z0 - 1 + k, z0 + d - k]) if (z <= z0 + d - k && z >= z0 - 1 + k) set(x, y, z, 'roof')
        if (x !== x0 - 1 && x !== x0 + w) for (let z = z0 + k; z < z0 + d - k; z++) if (x === x0 || x === x0 + w - 1) set(x, y, z, 'planks')
      }
    }
    const cx = x0 + w - 2
    const cz = z0 + 1
    for (let y = h + 1; y <= h + steps + 2; y++) set(cx, y, cz, 'cobble')
    chimneys.push({ x: cx, y: h + steps + 3, z: cz })
    path(x0 + Math.floor(w / 2), z0 + (z0 > 0 ? -1 : d), 0, 0)
  }

  house(-10, -4, 5, 5, 3)
  house(-3, -11, 6, 5, 3)
  house(4, -9, 5, 4, 3)
  house(-8, 5, 5, 4, 3)
  house(1, 8, 5, 4, 3)

  // Plaza in the middle (the big painted tree stands in front of it), with lantern posts.
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (Math.abs(x) + Math.abs(z) <= 3) set(x, 0, z, 'path')
  const lanterns: [number, number, number][] = []
  for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    set(x, 1, z, 'log')
    set(x, 2, z, 'log')
    lanterns.push([x, 3, z])
  }

  // Spruces around the rim, strung with colored lights.
  const treeLights: [number, number, number][] = []
  for (const [x, z] of [[-11, 2], [10, -3], [11, 3], [-4, 11], [8, 9], [-11, -8], [9, -10], [-6, -12], [12, -1]]) {
    if (!get(x, 0, z)) continue
    for (let y = 1; y <= 2; y++) set(x, y, z, 'log')
    ;[2, 1, 1, 0].forEach((rad, i) => {
      for (let dx = -rad; dx <= rad; dx++)
        for (let dz = -rad; dz <= rad; dz++) {
          if (Math.abs(dx) + Math.abs(dz) > rad) continue
          set(x + dx, 3 + i, z + dz, 'leaves')
          if (rad && Math.abs(dx) + Math.abs(dz) === rad && r() < 0.5) treeLights.push([x + dx + Math.sign(dx) * 0.55, 3 + i + 0.1, z + dz + Math.sign(dz) * 0.55])
        }
    })
    set(x, 7, z, 'leaves')
  }

  return { blocks, chimneys, windows, treeLights, lanterns }
}

/** Soft round glow texture for sprites (smoke, star, window light). */
function glowTexture(): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new CanvasTexture(c)
  disposables.push(t)
  return t
}

export function mountWorld(slot: HTMLElement): () => void {
  disposables.length = 0
  const canvas = document.createElement('canvas')
  canvas.className = 'world'
  slot.appendChild(canvas)

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1))
  renderer.setClearColor(0x000000, 0)

  const scene = new Scene()
  scene.fog = new Fog(0x1d2f5a, 30, 64)
  const camera = new PerspectiveCamera(30, 2, 1, 200)
  camera.position.set(0, 15, 44)
  camera.lookAt(0, 1, 0)

  scene.add(new HemisphereLight(0x9fb8ff, 0x1a2440, 1.3))
  const moon = new DirectionalLight(0xc8d8ff, 1.4)
  moon.position.set(20, 30, 10)
  scene.add(moon)

  const r = rng(1225)
  const island = new Group()
  scene.add(island)

  const village = buildVillage(r)
  const mats = blockMaterials(textures())
  const geo = new BoxGeometry(1, 1, 1)
  disposables.push(geo)

  // One instanced mesh per block type keeps this to a dozen draw calls.
  const byType = new Map<string, [number, number, number][]>()
  for (const [key, type] of village.blocks) {
    const list = byType.get(type) ?? []
    list.push(key.split(',').map(Number) as [number, number, number])
    byType.set(type, list)
  }
  const dummy = new Object3D()
  for (const [type, list] of byType) {
    const mesh = new InstancedMesh(geo, mats[type], list.length)
    list.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    island.add(mesh)
  }

  // Tree lights: tiny unlit cubes in Christmas colors, plus a star.
  const lightGeo = new BoxGeometry(0.32, 0.32, 0.32)
  const lightMat = new MeshBasicMaterial()
  disposables.push(lightGeo, lightMat)
  const bulbs = new InstancedMesh(lightGeo, lightMat, village.treeLights.length)
  const palette = ['#ff4b4b', '#ffd34d', '#4dd2ff', '#7cff6b', '#ff8c3a'].map((c) => new Color(c))
  village.treeLights.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z)
    dummy.updateMatrix()
    bulbs.setMatrixAt(i, dummy.matrix)
    bulbs.setColorAt(i, palette[i % palette.length])
  })
  island.add(bulbs)

  const glow = glowTexture()
  const sprite = (color: number, size: number, opacity: number) => {
    const m = new SpriteMaterial({ map: glow, color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })
    disposables.push(m)
    const s = new Sprite(m)
    s.scale.set(size, size, 1)
    return s
  }
  // Lantern posts: a warm block with a glow.
  const lanternMat = new MeshBasicMaterial({ color: 0xffc45c })
  disposables.push(lanternMat)
  const lanternGlows: Sprite[] = []
  for (const [x, y, z] of village.lanterns) {
    const l = new InstancedMesh(lightGeo, lanternMat, 1)
    dummy.position.set(x, y - 0.3, z)
    dummy.scale.set(1.6, 1.6, 1.6)
    dummy.updateMatrix()
    l.setMatrixAt(0, dummy.matrix)
    dummy.scale.set(1, 1, 1)
    island.add(l)
    const g = sprite(0xffb347, 2.6, 0.6)
    g.position.set(x, y - 0.3, z)
    island.add(g)
    lanternGlows.push(g)
  }

  // Warm light spilling from windows onto the snow.
  for (const [x, y, z] of village.windows.filter((_, i) => i % 3 === 0)) {
    const s = sprite(0xffb347, 2.4, 0.35)
    s.position.set(x, y, z)
    island.add(s)
  }
  for (const [x, z] of [[-7.5, -1.5], [0, -8.5], [6.5, -7], [-5.5, 7], [3.5, 10]]) {
    const p = new PointLight(0xffb060, 14, 9, 1.6)
    p.position.set(x, 2.5, z)
    island.add(p)
  }

  // Chimney smoke: a few puffs rising and fading, recycled.
  const smoke = village.chimneys.flatMap((c) =>
    Array.from({ length: 5 }, (_, k) => {
      const s = new Sprite(new SpriteMaterial({ map: glow, color: 0xb9c6dc, transparent: true, opacity: 0, depthWrite: false }))
      disposables.push(s.material)
      s.position.set(c.x, c.y, c.z)
      island.add(s)
      return { s, base: c, t: k / 5 }
    })
  )

  // Size the canvas to its CSS box.
  const resize = () => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()

  // About 30 fps, paused while hidden or on another tab.
  let raf = 0
  let last = 0
  let angle = -0.6
  const view = slot.closest<HTMLElement>('.view')
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    if (now - last < 33 || document.hidden || (view && view.dataset.page !== 'home')) return
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const still = reducedMotion()
    if (!still) {
      angle += dt * 0.07
      island.rotation.y = angle
      island.position.y = Math.sin(now / 2400) * 0.25
      for (const p of smoke) {
        p.t = (p.t + dt * 0.18) % 1
        p.s.position.set(p.base.x + p.t * 1.2, p.base.y + p.t * 4, p.base.z + p.t * 0.4)
        const size = 0.6 + p.t * 1.8
        p.s.scale.set(size, size, 1)
        ;(p.s.material as SpriteMaterial).opacity = Math.sin(p.t * Math.PI) * 0.35
      }
      lanternGlows.forEach((g, i) => (g.material.opacity = 0.5 + Math.sin(now / 300 + i * 1.7) * 0.08))
    } else {
      island.rotation.y = angle
    }
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(frame)

  return () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    for (const d of disposables) d.dispose()
    disposables.length = 0
    renderer.dispose()
    canvas.remove()
  }
}
