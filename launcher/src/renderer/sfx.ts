// All sound effects are synthesized here with Web Audio: no audio files, no licenses.
let ctx: AudioContext | null = null
let master: GainNode | null = null
let enabled = true
let volume = 0.6
/** When the last sound started. The general button click stays quiet if a button already played its own sound. */
let lastAt = -1e9

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled) return null
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = volume
    const comp = ctx.createDynamicsCompressor()
    master.connect(comp).connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
  lastAt = performance.now()
  return { ctx, out: master! }
}

export function configureSfx(on: boolean, vol: number): void {
  enabled = on
  volume = vol
  if (master) master.gain.value = vol
}

function noiseBuffer(c: AudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return buf
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
}

/** A struck metal bell: inharmonic partials with fast-to-slow decay. */
function bell(freq: number, when = 0, gain = 0.18, length = 1.4): void {
  const a = audio()
  if (!a) return
  const t = a.ctx.currentTime + when
  for (const [ratio, amp, dec] of [[1, 1, 1], [2.76, 0.45, 0.6], [5.4, 0.22, 0.35], [8.93, 0.1, 0.2]]) {
    const o = a.ctx.createOscillator()
    const g = a.ctx.createGain()
    o.type = 'sine'
    o.frequency.value = freq * ratio
    env(g, t, gain * amp, 0.004, length * dec)
    o.connect(g).connect(a.out)
    o.start(t)
    o.stop(t + length * dec + 0.05)
  }
}

/** One tiny sleigh-bell hit: a burst of high detuned partials. */
function sleigh(when = 0, gain = 0.05): void {
  const a = audio()
  if (!a) return
  const t = a.ctx.currentTime + when
  for (let i = 0; i < 3; i++) {
    const o = a.ctx.createOscillator()
    const g = a.ctx.createGain()
    o.type = 'triangle'
    o.frequency.value = 4200 + Math.random() * 3200
    env(g, t + i * 0.006, gain, 0.002, 0.09 + Math.random() * 0.05)
    o.connect(g).connect(a.out)
    o.start(t)
    o.stop(t + 0.2)
  }
}

// ---------------------------------------------------------------- click sounds

type Synth = (c: AudioContext, out: AudioNode) => void
/** Short decaying tone. */
function tone(c: AudioContext, out: AudioNode, type: OscillatorType, from: number, to: number, peak: number, decay: number, at = 0): void {
  const t = c.currentTime + at
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(from, t)
  o.frequency.exponentialRampToValueAtTime(to, t + decay * 0.8)
  env(g, t, peak, 0.002, decay)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + decay + 0.05)
}
/** Short filtered noise. */
function hush(c: AudioContext, out: AudioNode, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number): void {
  const t = c.currentTime
  const n = c.createBufferSource()
  n.buffer = noiseBuffer(c, decay + 0.05)
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const g = c.createGain()
  env(g, t, peak, 0.002, decay)
  n.connect(f).connect(g).connect(out)
  n.start(t)
}

const CLICKS: Record<string, Synth> = {
  // Soft and round: a low felt "thock" with almost no top end.
  cream: (c, out) => {
    tone(c, out, 'sine', 300, 170, 0.26, 0.075)
    tone(c, out, 'triangle', 620, 420, 0.035, 0.04)
    hush(c, out, 'lowpass', 1300, 0.7, 0.09, 0.03)
  },
  // Even softer and lower, a little bouncy.
  marshmallow: (c, out) => {
    tone(c, out, 'sine', 210, 120, 0.3, 0.11)
    tone(c, out, 'sine', 420, 260, 0.05, 0.06, 0.012)
  },
  // A bubble pop: the pitch jumps up.
  pop: (c, out) => {
    tone(c, out, 'sine', 380, 980, 0.18, 0.06)
    hush(c, out, 'bandpass', 1800, 1.5, 0.03, 0.02)
  },
  // A small wooden key, like a marimba.
  wood: (c, out) => {
    tone(c, out, 'sine', 640, 600, 0.16, 0.09)
    tone(c, out, 'sine', 1720, 1650, 0.04, 0.035)
  },
  // A step in fresh snow.
  snow: (c, out) => {
    hush(c, out, 'bandpass', 900, 0.9, 0.22, 0.05)
    hush(c, out, 'highpass', 3500, 0.7, 0.03, 0.025)
  },
  // The old one: a blocky stone button.
  stone: (c, out) => {
    hush(c, out, 'bandpass', 2400, 4, 0.5, 0.035)
    tone(c, out, 'square', 900, 420, 0.06, 0.045)
  }
}
export const CLICK_SOUNDS = [
  { id: 'cream', name: 'Cream', hint: 'Soft, low and round. Default.' },
  { id: 'marshmallow', name: 'Marshmallow', hint: 'Softer and bouncier.' },
  { id: 'pop', name: 'Pop', hint: 'A small bubble.' },
  { id: 'wood', name: 'Wood', hint: 'A little marimba key.' },
  { id: 'snow', name: 'Snow', hint: 'A step in fresh snow.' },
  { id: 'stone', name: 'Stone', hint: 'The old blocky click.' }
]
let currentClick = localStorage.getItem('ml.clickSound') ?? 'cream'
export const clickSound = () => currentClick
export function setClickSound(id: string): void {
  if (!CLICKS[id]) return
  currentClick = id
  localStorage.setItem('ml.clickSound', id)
}

export const sfx = {
  /** New chat message for you: two soft bell notes and a whisper of sleigh bells. */
  ping(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    ;[1318.5, 1975.5].forEach((f, i) => {
      const o = a.ctx.createOscillator()
      const g = a.ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      env(g, t + i * 0.09, 0.07, 0.003, 0.35)
      o.connect(g).connect(a.out)
      o.start(t + i * 0.09)
      o.stop(t + i * 0.09 + 0.45)
    })
    sleigh(0.05, 0.012)
  },
  /** The UI click. Which one is picked in dev tools (default: cream). */
  click(): void {
    const a = audio()
    if (!a) return
    ;(CLICKS[currentClick] ?? CLICKS.cream)(a.ctx, a.out)
  },
  /** One notch of the case strip passing the marker: a short wooden tick. */
  tick(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    const o = a.ctx.createOscillator()
    const g = a.ctx.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(1500 + Math.random() * 200, t)
    o.frequency.exponentialRampToValueAtTime(700, t + 0.03)
    env(g, t, 0.09, 0.001, 0.04)
    o.connect(g).connect(a.out)
    o.start(t)
    o.stop(t + 0.06)
  },
  /** Item reveal. Grows with rarity: 0 = common ... 4 = legendary. */
  reveal(rarity: number): void {
    const chords = [[784, 988], [784, 988, 1175], [659, 988, 1319, 1568], [587, 880, 1175, 1480, 1760], [523, 784, 1047, 1319, 1568, 2093]]
    const notes = chords[Math.max(0, Math.min(4, rarity))]
    notes.forEach((f, i) => bell(f, i * (rarity >= 3 ? 0.07 : 0.05), 0.1 + rarity * 0.015, 1.4 + rarity * 0.4))
    if (rarity >= 2) sfx.jingle()
    if (rarity >= 4) setTimeout(() => sfx.success(), 420)
  },
  /** Creeper blast: low thump plus a burst of noise. */
  boom(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    const n = a.ctx.createBufferSource()
    n.buffer = noiseBuffer(a.ctx, 0.9)
    const lp = a.ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(3200, t)
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.8)
    const g = a.ctx.createGain()
    env(g, t, 0.6, 0.004, 0.8)
    n.connect(lp).connect(g).connect(a.out)
    n.start(t)
    const o = a.ctx.createOscillator()
    const og = a.ctx.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(110, t)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.5)
    env(og, t, 0.5, 0.005, 0.55)
    o.connect(og).connect(a.out)
    o.start(t)
    o.stop(t + 0.6)
  },
  /** Rubber shoe squeak. */
  squeak(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    const o = a.ctx.createOscillator()
    const g = a.ctx.createGain()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(900, t)
    o.frequency.exponentialRampToValueAtTime(1900, t + 0.08)
    o.frequency.exponentialRampToValueAtTime(1300, t + 0.18)
    const bp = a.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1500
    bp.Q.value = 6
    env(g, t, 0.18, 0.01, 0.2)
    o.connect(bp).connect(g).connect(a.out)
    o.start(t)
    o.stop(t + 0.25)
  },
  /** Cash register "ka-ching". */
  kaching(): void {
    sfx.click()
    bell(2637, 0.06, 0.12, 0.9)
    bell(3136, 0.12, 0.1, 1.1)
    for (let i = 0; i < 5; i++) sleigh(0.1 + i * 0.03, 0.04)
  },
  tab(): void {
    sfx.click()
  },
  /**
   * The click every button makes, unless it already played its own sound for this press.
   * `since` is when the press happened (the event's timeStamp): any sound after that counts, even if the
   * button's own handler took a while (opening the wardrobe used to play the click twice).
   */
  buttonClick(since: number): void {
    setTimeout(() => {
      if (lastAt < since) sfx.click()
    }, 0)
  },
  jingle(): void {
    for (let i = 0; i < 9; i++) sleigh(i * 0.045 + Math.random() * 0.02, 0.045)
  },
  success(): void {
    ;[1046.5, 1318.5, 1568, 2093].forEach((f, i) => bell(f, i * 0.09, 0.12, 1.6))
  },
  play(): void {
    sfx.jingle()
    ;[523.25, 659.25, 783.99].forEach((f) => bell(f, 0.05, 0.1, 2.2))
    bell(1046.5, 0.28, 0.12, 2)
  },
  error(): void {
    bell(392, 0, 0.14, 1)
    bell(311.1, 0.16, 0.14, 1.2)
  },
  door(): void {
    bell(1760, 0, 0.07, 0.8)
  },
  /** Creeper fuse: rising hiss. */
  hiss(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    const n = a.ctx.createBufferSource()
    n.buffer = noiseBuffer(a.ctx, 1.6)
    const hp = a.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(1800, t)
    hp.frequency.linearRampToValueAtTime(5200, t + 1.4)
    const g = a.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.22, t + 1.2)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5)
    n.connect(hp).connect(g).connect(a.out)
    n.start(t)
  },
  /** Soft snow puff after the creeper calms down. */
  puff(): void {
    const a = audio()
    if (!a) return
    const t = a.ctx.currentTime
    const n = a.ctx.createBufferSource()
    n.buffer = noiseBuffer(a.ctx, 0.5)
    const lp = a.ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1200, t)
    lp.frequency.exponentialRampToValueAtTime(200, t + 0.4)
    const g = a.ctx.createGain()
    env(g, t, 0.3, 0.01, 0.4)
    n.connect(lp).connect(g).connect(a.out)
    n.start(t)
  }
}
