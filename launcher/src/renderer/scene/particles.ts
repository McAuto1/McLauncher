import { pointer, reducedMotion } from '../util'

// Falling snow (swirls away from the cursor) and fireplace embers, drawn on canvases.

interface Flake { x: number; y: number; r: number; vy: number; vx: number; phase: number; depth: number }

function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')!
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = canvas.clientWidth * dpr
    canvas.height = canvas.clientHeight * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  return ctx
}

/** Pre-rendered soft dot, much cheaper than shadowBlur per particle. */
function sprite(color: string, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, color)
  grad.addColorStop(0.4, color.replace(/[\d.]+\)$/, '0.55)'))
  grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'))
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

/** A tiny green banknote. */
function billSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 48
  c.height = 24
  const g = c.getContext('2d')!
  g.fillStyle = '#5fa35a'
  g.fillRect(0, 0, 48, 24)
  g.strokeStyle = '#2f6b2b'
  g.lineWidth = 2
  g.strokeRect(2, 2, 44, 20)
  g.fillStyle = '#cfe8c0'
  g.beginPath()
  g.arc(24, 12, 6, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#2f6b2b'
  g.font = 'bold 10px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('$', 24, 12.5)
  return c
}

export class Snow {
  private flakes: Flake[] = []
  private ctx: CanvasRenderingContext2D
  private dot = sprite('rgba(255,255,255,1)', 32)
  private running = true
  private wind = 0
  private cash = false
  private bill = billSprite()

  /** Arech Driller egg: the snow turns into banknotes for a while. */
  setCash(on: boolean): void { this.cash = on }

  constructor(private canvas: HTMLCanvasElement, private count: number) {
    this.ctx = fit(canvas)
    this.setCount(count)
    requestAnimationFrame(this.frame)
  }

  setCount(n: number): void {
    this.count = reducedMotion() ? Math.min(n, 60) : n
    while (this.flakes.length < this.count) this.flakes.push(this.make(true))
    this.flakes.length = this.count
  }

  pause(p: boolean): void {
    this.running = !p
    if (!p) requestAnimationFrame(this.frame)
  }

  private make(anywhere: boolean): Flake {
    const depth = Math.random()
    return {
      x: Math.random() * this.canvas.clientWidth,
      y: anywhere ? Math.random() * this.canvas.clientHeight : -10,
      r: 0.8 + depth * 2.6,
      vy: 0.25 + depth * 0.9,
      vx: 0,
      phase: Math.random() * Math.PI * 2,
      depth
    }
  }

  private frame = (t: number) => {
    if (!this.running) return
    const { ctx, canvas } = this
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    ctx.clearRect(0, 0, w, h)
    this.wind += (Math.sin(t / 7000) * 0.35 - this.wind) * 0.01
    const rect = canvas.getBoundingClientRect()
    const mx = pointer.px - rect.left
    const my = pointer.py - rect.top
    const slow = reducedMotion() ? 0.4 : 1
    for (const f of this.flakes) {
      // Push flakes away from the cursor like a little gust.
      const dx = f.x - mx
      const dy = f.y - my
      const d2 = dx * dx + dy * dy
      if (d2 < 110 * 110 && !reducedMotion()) {
        const d = Math.sqrt(d2) || 1
        const force = (1 - d / 110) * 1.6
        f.vx += (dx / d) * force + (-dy / d) * force * 0.6
        f.vy += (dy / d) * force * 0.4
      }
      f.vx *= 0.94
      f.vy += ((0.25 + f.depth * 0.9) - f.vy) * 0.05
      f.x += (f.vx + this.wind * (0.5 + f.depth) + Math.sin(t / 1600 + f.phase) * 0.25) * slow
      f.y += f.vy * slow
      if (f.y > h + 8 || f.x < -20 || f.x > w + 20) Object.assign(f, this.make(false), { x: Math.random() * w })
      const s = f.r * 3.2
      ctx.globalAlpha = 0.35 + f.depth * 0.6
      if (this.cash) {
        const bw = 10 + f.depth * 16
        ctx.save()
        ctx.translate(f.x, f.y)
        ctx.rotate(Math.sin(t / 900 + f.phase) * 0.9)
        ctx.scale(1, Math.cos(t / 500 + f.phase * 3))
        ctx.drawImage(this.bill, -bw / 2, -bw / 4, bw, bw / 2)
        ctx.restore()
      } else {
        ctx.drawImage(this.dot, f.x - s / 2, f.y - s / 2, s, s)
      }
    }
    ctx.globalAlpha = 1
    requestAnimationFrame(this.frame)
  }
}

interface Ember { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }

export class Embers {
  private list: Ember[] = []
  private ctx: CanvasRenderingContext2D
  private dot = sprite('rgba(255,170,80,1)', 24)
  private running = true

  constructor(private canvas: HTMLCanvasElement, private rate: number) {
    this.ctx = fit(canvas)
    requestAnimationFrame(this.frame)
  }

  setRate(r: number): void { this.rate = r }
  pause(p: boolean): void {
    this.running = !p
    if (!p) requestAnimationFrame(this.frame)
  }

  private frame = () => {
    if (!this.running) return
    const { ctx, canvas } = this
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    ctx.clearRect(0, 0, w, h)
    if (!reducedMotion() && Math.random() < this.rate) {
      this.list.push({ x: w * (0.05 + Math.random() * 0.3), y: h + 4, vx: Math.random() * 0.6, vy: -(0.5 + Math.random() * 1.1), life: 0, max: 160 + Math.random() * 160, size: 3 + Math.random() * 5 })
    }
    ctx.globalCompositeOperation = 'lighter'
    this.list = this.list.filter((e) => {
      e.life++
      e.x += e.vx + Math.sin(e.life / 18) * 0.35
      e.y += e.vy
      e.vy *= 0.997
      const k = 1 - e.life / e.max
      if (k <= 0) return false
      ctx.globalAlpha = Math.min(1, k * 1.6) * 0.9
      const s = e.size * (0.6 + k * 0.6)
      ctx.drawImage(this.dot, e.x - s, e.y - s, s * 2, s * 2)
      return true
    })
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    requestAnimationFrame(this.frame)
  }
}
