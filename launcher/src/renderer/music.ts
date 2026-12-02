import type { Track } from '../shared/config'

/** Background music: soft auto-play, fades in and out, pauses while Minecraft runs. */
export class Music {
  private el = new Audio()
  private tracks: Track[] = []
  private index = 0
  private target = 0.25
  private fadeTimer = 0
  private wanted = true
  onChange: () => void = () => {}

  constructor() {
    this.el.addEventListener('ended', () => this.next())
    this.el.addEventListener('play', () => this.onChange())
    this.el.addEventListener('pause', () => this.onChange())
  }

  get hasTracks(): boolean { return this.tracks.length > 0 }
  get playing(): boolean { return !this.el.paused }
  get title(): string { return this.tracks[this.index]?.title ?? '' }

  load(tracks: Track[]): void {
    const shuffle = (list: Track[]) => list.map((t) => [Math.random(), t] as const).sort((a, b) => a[0] - b[0]).map(([, t]) => t)
    this.tracks = [...tracks.filter((t) => t.first), ...shuffle(tracks.filter((t) => !t.first))]
    this.index = 0
    if (this.hasTracks) this.el.src = this.tracks[0].url
    this.onChange()
  }

  setVolume(v: number): void {
    this.target = v
    if (this.playing) this.el.volume = v
  }

  private fade(to: number, ms: number, done?: () => void): void {
    clearInterval(this.fadeTimer)
    const from = this.el.volume
    const start = performance.now()
    this.fadeTimer = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / ms)
      this.el.volume = Math.max(0, Math.min(1, from + (to - from) * k))
      if (k >= 1) {
        clearInterval(this.fadeTimer)
        done?.()
      }
    }, 50)
  }

  async start(): Promise<void> {
    if (!this.hasTracks) return
    this.wanted = true
    this.el.volume = 0
    try {
      await this.el.play()
      this.fade(this.target, 4000)
    } catch {
      // Autoplay refused: start on the first click anywhere instead.
      addEventListener('pointerdown', () => this.wanted && this.start(), { once: true })
    }
  }

  stop(fadeMs = 1500): void {
    this.wanted = false
    if (!this.playing) return
    this.fade(0, fadeMs, () => this.el.pause())
  }

  toggle(): void {
    if (this.playing) this.stop(600)
    else this.start()
  }

  next(): void {
    if (!this.hasTracks) return
    this.index = (this.index + 1) % this.tracks.length
    this.el.src = this.tracks[this.index].url
    if (this.wanted) this.el.play().catch(() => {})
    this.onChange()
  }

  /** Pause for the game; remember whether to resume. */
  private resumeAfterGame = false
  pauseForGame(): void {
    this.resumeAfterGame = this.playing
    this.stop(2000)
  }
  resumeFromGame(): void {
    if (this.resumeAfterGame) this.start()
  }
}
