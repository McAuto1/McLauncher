// Makes McLauncher's own Christmas song: "Jingle Bells" (James Lord Pierpont, 1857, public domain)
// as an original music-box arrangement, synthesized from scratch. No samples, no recordings.
//   node scripts/music/make-christmas.cjs            -> resources/music/Jingle Bells - McLauncher music box.ogg (needs ffmpeg)
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const RATE = 44100
const BPM = 104
const BEAT = 60 / BPM
const BAR = BEAT * 4

// ---------- notes
const NAMES = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 }
const freq = (n) => {
  const m = /^([A-G]#?)(\d)$/.exec(n)
  const midi = 12 * (Number(m[2]) + 1) + NAMES[m[1]]
  return 440 * Math.pow(2, (midi - 69) / 12)
}
/** "E5:1 E5:1 E5:2" -> [{n, beats}] ; "r" = rest */
const seq = (s) => s.trim().split(/\s+/).map((t) => { const [n, b] = t.split(':'); return { n, b: Number(b) } })

const VERSE = seq(`
  G4:1 E5:1 D5:1 C5:1  G4:3 G4:0.5 G4:0.5  G4:1 E5:1 D5:1 C5:1  A4:4
  A4:1 F5:1 E5:1 D5:1  B4:4  G5:1 G5:1 F5:1 D5:1  E5:4
  G4:1 E5:1 D5:1 C5:1  G4:4  G4:1 E5:1 D5:1 C5:1  A4:3 A4:1
  A4:1 F5:1 E5:1 D5:1  G5:1 G5:1 G5:1 G5:1  A5:1 G5:1 F5:1 D5:1  C5:2 G5:2`)
const CHORUS = seq(`
  E5:1 E5:1 E5:2  E5:1 E5:1 E5:2  E5:1 G5:1 C5:1.5 D5:0.5  E5:4
  F5:1 F5:1 F5:1.5 F5:0.5  F5:1 E5:1 E5:1 E5:0.5 E5:0.5  E5:1 D5:1 D5:1 E5:1  D5:2 G5:2
  E5:1 E5:1 E5:2  E5:1 E5:1 E5:2  E5:1 G5:1 C5:1.5 D5:0.5  E5:4
  F5:1 F5:1 F5:1.5 F5:0.5  F5:1 E5:1 E5:1 E5:0.5 E5:0.5  G5:1 G5:1 F5:1 D5:1  C5:4`)
// One chord per bar: [bass root, chord tones]
const CH = {
  C: ['C3', ['C4', 'E4', 'G4']], F: ['F2', ['F4', 'A4', 'C5']], G: ['G2', ['G4', 'B4', 'D5']],
  G7: ['G2', ['G4', 'B4', 'F5']], D7: ['D3', ['D4', 'F#4', 'C5']], Am: ['A2', ['A4', 'C5', 'E5']], Dm: ['D3', ['D4', 'F4', 'A4']]
}
const VERSE_CH = 'C C C F Dm G7 G7 C C C C F Dm G7 G7 C'.split(' ')
const CHORUS_CH = 'C C C C F C D7 G C C C C F C G7 C'.split(' ')

// ---------- voices (each returns a Float32Array to mix in)
function musicBox(f, dur, vel) {
  const len = Math.floor((dur + 2.2) * RATE)
  const out = new Float32Array(len)
  const ph = Math.random() * 6.28
  for (let i = 0; i < len; i++) {
    const t = i / RATE
    const att = Math.min(1, t / 0.003)
    const s =
      Math.sin(2 * Math.PI * f * t + ph) * Math.exp(-t * 2.2) +
      0.32 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 4.5) +
      0.12 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t * 7) +
      0.05 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 16) // the bright "tine" ping
    out[i] = s * att * vel
  }
  return out
}
function bass(f, dur, vel) {
  const len = Math.floor((dur + 0.6) * RATE)
  const out = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const t = i / RATE
    const env = Math.min(1, t / 0.01) * Math.exp(-t * 1.6) * (t > dur ? Math.exp(-(t - dur) * 8) : 1)
    out[i] = (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * env * vel
  }
  return out
}
function pad(freqs, dur, vel) {
  const len = Math.floor((dur + 1.2) * RATE)
  const out = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const t = i / RATE
    const env = Math.min(1, t / 0.6) * (t > dur ? Math.exp(-(t - dur) * 3) : 1)
    let s = 0
    for (const f of freqs) {
      const vib = 1 + 0.0025 * Math.sin(2 * Math.PI * 5 * t)
      s += Math.sin(2 * Math.PI * f * vib * t) + 0.3 * Math.sin(2 * Math.PI * f * 2.003 * t) + 0.12 * Math.sin(2 * Math.PI * f * 3.006 * t)
      s += 0.6 * Math.sin(2 * Math.PI * f * 1.004 * t) // chorus
    }
    out[i] = (s / freqs.length) * env * vel
  }
  return out
}
function sleighBell(vel) {
  // A few tiny metal "jingles" a few ms apart: high partials with fast decay.
  const len = Math.floor(0.25 * RATE)
  const out = new Float32Array(len)
  for (let k = 0; k < 4; k++) {
    const off = Math.floor((k * 0.009 + Math.random() * 0.006) * RATE)
    const fs = [5200, 6900, 8300, 9700].map((f) => f * (0.97 + Math.random() * 0.06))
    for (let i = off; i < len; i++) {
      const t = (i - off) / RATE
      let s = 0
      for (const f of fs) s += Math.sin(2 * Math.PI * f * t + k)
      out[i] += (s / fs.length) * Math.exp(-t * 38) * vel * (1 - k * 0.15)
    }
  }
  return out
}
function chime(f, vel) {
  const len = Math.floor(4 * RATE)
  const out = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const t = i / RATE
    out[i] = (Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 1.1) + 0.4 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 3) +
      0.2 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 6)) * Math.min(1, t / 0.002) * vel
  }
  return out
}

// ---------- score
const parts = [] // {t, buf, pan}
const at = (t, buf, pan = 0) => parts.push({ t, buf, pan })
let time = 0.4

function melody(notes, start, opts) {
  let t = start
  for (const { n, b } of notes) {
    const d = b * BEAT
    if (n !== 'r') {
      const swing = (Math.random() - 0.5) * 0.012 // a little human
      at(t + swing, musicBox(freq(n), d, opts.vel), opts.pan)
      if (opts.octave) at(t + swing + 0.004, musicBox(freq(n) * 2, d, opts.vel * 0.35), -opts.pan)
    }
    t += d
  }
  return t
}
function harmony(chords, start, opts) {
  chords.forEach((c, i) => {
    const [root, tones] = CH[c]
    const t = start + i * BAR
    at(t, bass(freq(root), BEAT * 1.8, 0.42 * opts.bass), 0)
    at(t + BEAT * 2, bass(freq(root) * (c === 'C' ? 1.5 : 1), BEAT * 1.8, 0.34 * opts.bass), 0) // root, then fifth on C bars
    // soft broken chord on the off-beats
    tones.forEach((n, k) => at(t + BEAT * (1 + k) + BEAT * 0.5, musicBox(freq(n), BEAT, 0.16 * opts.arp), (k - 1) * 0.5))
    if (opts.pad) at(t, pad(tones.map(freq).map((f) => f / 2), BAR, 0.1), 0)
    if (opts.bells) for (let k = 0; k < 8; k++) at(t + k * BEAT * 0.5, sleighBell(k % 2 ? 0.022 : 0.04), 0.2)
  })
}

// Intro: falling chimes, then a short bell shake
;['G6', 'E6', 'C6', 'G5', 'E5', 'C5'].forEach((n, i) => at(time + i * 0.16, chime(freq(n), 0.22), (i % 2 ? 0.4 : -0.4)))
time += 2 * BAR

// Pass 1: verse + chorus, just the music box with bass
harmony(VERSE_CH, time, { bass: 0.8, arp: 0.8 })
time = melody(VERSE, time, { vel: 0.5, pan: -0.1 })
harmony(CHORUS_CH, time, { bass: 1, arp: 1, bells: true })
time = melody(CHORUS, time, { vel: 0.55, pan: -0.1 })

// Pass 2: chorus again, warmer, with an octave on top and the pad
harmony(CHORUS_CH, time, { bass: 1, arp: 0.8, pad: true, bells: true })
time = melody(CHORUS, time, { vel: 0.55, pan: -0.1, octave: true })

// Ending: slow final chord and chimes
;['C3', 'G3'].forEach((n) => at(time, bass(freq(n), BAR * 1.5, 0.35)))
at(time, pad(['C4', 'E4', 'G4'].map(freq).map((f) => f / 2), BAR * 1.5, 0.12))
;['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'].forEach((n, i) => at(time + i * 0.11, chime(freq(n), 0.17), (i % 2 ? 0.4 : -0.4)))
const total = time + BAR * 1.5 + 4.5

// ---------- mix
const L = new Float32Array(Math.ceil(total * RATE))
const R = new Float32Array(L.length)
for (const { t, buf, pan } of parts) {
  const o = Math.floor(t * RATE)
  const gl = Math.cos((pan + 1) * Math.PI / 4)
  const gr = Math.sin((pan + 1) * Math.PI / 4)
  for (let i = 0; i < buf.length && o + i < L.length; i++) {
    L[o + i] += buf[i] * gl
    R[o + i] += buf[i] * gr
  }
}

// Small room reverb (Schroeder: combs + allpasses), slightly different per side for width.
function reverb(x, seed) {
  const combs = [1557, 1617, 1491, 1422].map((n) => n + seed)
  const out = new Float32Array(x.length)
  for (const n of combs) {
    const buf = new Float32Array(n)
    let idx = 0, lp = 0
    for (let i = 0; i < x.length; i++) {
      const y = buf[idx]
      lp = y * 0.7 + lp * 0.3
      buf[idx] = x[i] + lp * 0.72
      out[i] += y * 0.25
      idx = (idx + 1) % n
    }
  }
  for (const n of [225, 556].map((n) => n + (seed >> 2))) {
    const buf = new Float32Array(n)
    let idx = 0
    for (let i = 0; i < out.length; i++) {
      const b = buf[idx]
      const y = -out[i] + b
      buf[idx] = out[i] + b * 0.5
      out[i] = y
      idx = (idx + 1) % n
    }
  }
  return out
}
const wl = reverb(L, 0)
const wr = reverb(R, 37)
let peak = 0
for (let i = 0; i < L.length; i++) {
  L[i] = L[i] * 0.82 + wl[i] * 0.28
  R[i] = R[i] * 0.82 + wr[i] * 0.28
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
}
const gain = 0.85 / peak // about -1.4 dB peak
// Fade the tail
const fade = Math.floor(2.5 * RATE)
for (let i = 0; i < fade; i++) {
  const k = 1 - i / fade
  L[L.length - fade + i] *= k
  R[R.length - fade + i] *= k
}

// ---------- write WAV, then OGG
const pcm = Buffer.alloc(L.length * 4)
for (let i = 0; i < L.length; i++) {
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * gain)) * 32767), i * 4)
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * gain)) * 32767), i * 4 + 2)
}
const header = Buffer.alloc(44)
header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8)
header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22)
header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34)
header.write('data', 36); header.writeUInt32LE(pcm.length, 40)

const outDir = path.join(__dirname, '..', '..', 'resources', 'music')
const wav = path.join(require('node:os').tmpdir(), 'mcl-christmas.wav')
const ogg = path.join(outDir, 'Jingle Bells - McLauncher music box.ogg')
fs.writeFileSync(wav, Buffer.concat([header, pcm]))
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', '5',
  '-metadata', 'title=Jingle Bells (McLauncher music box)', '-metadata', 'artist=McLauncher',
  '-metadata', 'comment=Jingle Bells by James Lord Pierpont (1857, public domain). Arrangement synthesized by McLauncher.', ogg])
fs.rmSync(wav)
console.log(`${path.basename(ogg)}: ${total.toFixed(1)} s, ${(fs.statSync(ogg).size / 1024).toFixed(0)} KB`)
