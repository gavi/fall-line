// Procedural stereo effects. The browser starts the mix on the first
// user gesture. All loops and transients are synthesized locally.
const clamp = (x) => Math.max(0, Math.min(1, x))
export function mixRide(p, running, fall = null) {
  const riding = running ? 1 : 0,
    airborne = fall && !fall.done && !fall.splash
  const v = airborne ? Math.min(42, fall.velocity ?? p.v) : p.v
  const roll = riding * clamp(v / 22)
  const wind = airborne || running ? clamp(v / 31) : 0
  const slip = roll * Math.abs(Math.sin(p.slip))
  const gust = 1 + 0.12 * Math.sin(p.s * 0.29) + 0.09 * Math.sin(p.s * 0.853)
  const gap = p.approach ?? Infinity
  const pass = riding / (1 + (gap / 8) ** 2)
  const pitch = gap > 0 ? 1 : 0.77
  const skid = slip * (0.88 + 0.12 * Math.sin(p.s * 1.4))
  const lean = p.lean * 0.46
  return {
    air: [wind ** 1.48 * 0.38 * gust, 305 + 32 * v, lean * 0.5],
    rush: [wind ** 1.6 * 0.16 * gust, 880 + 53 * v, -lean * 0.55],
    deck: [roll * 0.3 * (1 + 0.18 * Math.sin(p.s * 3.1)), 99 + v * 7, lean],
    wheels: [roll * (0.098 + 0.04 * p.load + 0.22 * p.edge), 260 + v * 21, lean],
    grit: [roll * p.edge * 0.22 + skid * 0.24 + roll * p.brake * 0.09, 1700 + v * 45, lean],
    scrub: [skid * 0.17, 510 + v * 28 + Math.sin(p.s * 1.9) * 37, p.hand * 0.46],
    pass: [pass * 0.45, 860 * pitch, -0.81],
    motor: [pass * 0.108, (101 + 22 * pass) * pitch, -0.83],
  }
}
export class Wheels {
  enabled = true
  init(ctx = new AudioContext()) {
    this.ctx = ctx
    const master = (this.master = ctx.createGain())
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -18
    compressor.knee.value = 13
    compressor.ratio.value = 4
    compressor.attack.value = 0.004
    compressor.release.value = 0.18
    master.gain.value = this.enabled ? 0.75 : 0
    master.connect(compressor).connect(ctx.destination)
    const buffer = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate))
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    this.layers = {}
    for (const [name, kind, q] of [
      ['air', 'lowpass', -0.8],
      ['rush', 'bandpass', 0.72],
      ['deck', 'bandpass', 1.7],
      ['wheels', 'bandpass', 1.1],
      ['grit', 'highpass', -0.8],
      ['scrub', 'bandpass', 4.2],
      ['pass', 'lowpass', 0],
      ['motor', 'triangle', 0],
    ]) {
      const source = kind === 'triangle' ? ctx.createOscillator() : ctx.createBufferSource()
      const gain = ctx.createGain(),
        pan = ctx.createStereoPanner()
      gain.gain.value = 0
      gain.connect(pan).connect(master)
      let freq
      if (kind === 'triangle') {
        source.type = 'triangle'
        source.connect(gain)
        freq = source.frequency
        source.start()
      } else {
        source.buffer = buffer
        source.loop = true
        const filter = ctx.createBiquadFilter()
        filter.type = kind
        filter.Q.value = q
        source.connect(filter).connect(gain)
        freq = filter.frequency
        source.start(0, Math.random() * 3.9)
      }
      this.layers[name] = { freq, gain: gain.gain, pan: pan.pan }
    }
  }
  start() {
    if (!this.enabled) return
    try {
      if (!this.ctx) this.init()
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    } catch {
      this.enabled = false
      this.ctx = null
    }
  }
  switch() {
    this.enabled = !this.enabled
    this.start()
    if (this.ctx) this.master.gain.setTargetAtTime(this.enabled ? 0.75 : 0, this.ctx.currentTime, 0.02)
  }
  burst(t, frequency, duration, level, pan = 0, tonal = false) {
    const ctx = this.ctx,
      gain = ctx.createGain(),
      stereo = ctx.createStereoPanner()
    const src = tonal ? ctx.createOscillator() : ctx.createBufferSource()
    let hz
    if (tonal) {
      src.type = 'sine'
      hz = src.frequency
    } else {
      src.buffer = this.noise
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      src.connect(filter).connect(gain)
      hz = filter.frequency
    }
    hz.setValueAtTime(frequency, t)
    hz.exponentialRampToValueAtTime(frequency * 0.43, t + duration)
    stereo.pan.value = pan
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, level), t + 0.003)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    gain.connect(stereo).connect(this.master)
    if (tonal) {
      src.connect(gain)
      src.start(t)
    } else src.start(t, Math.random() * 1.9)
    src.stop(t + duration)
  }
  impact(speed, t = this.ctx?.currentTime) {
    if (!this.ctx || !this.enabled || t - (this.lastHit ?? -1) < 0.109) return
    this.lastHit = t
    const k = clamp(speed / 15)
    this.burst(t, 142, 0.245, k * 0.43, 0, true)
    this.burst(t, 1820, 0.14, k * 0.57)
    this.burst(t + 0.026, 454, 0.45, k * 0.91, -0.15)
    this.burst(t + 0.078, 2310, 0.126, k * 0.17, 0.41)
  }
  update(p, running, fall = null, t = this.ctx?.currentTime) {
    if (!this.ctx) return
    const levels = mixRide(p, running, fall)
    for (const [name, [amp, hz, pos]] of Object.entries(levels)) {
      const channel = this.layers[name]
      channel.gain.setTargetAtTime(this.enabled ? amp : 0, t, 0.044)
      channel.freq.setTargetAtTime(hz, t, 0.066)
      channel.pan.setTargetAtTime(pos, t, 0.085)
    }
    if (!running) this.joint = null
    if (this.enabled && running && p.v > 2) {
      // Paired axle ticks track distance and the truck spacing.
      const joint = Math.floor((p.s + 0.6 * Math.sin(p.s * 0.56)) / 8.35)
      if (this.joint != null && this.joint !== joint) {
        for (const time of [t, t + 0.776 / p.v]) {
          this.burst(time, 470, 0.08, 0.29 * clamp(p.v / 18))
          this.burst(time, 139, 0.053, 0.065 * clamp(p.v / 18), 0, true)
        }
      }
      this.joint = joint
    }
    if (this.enabled && fall?.splash && !this.splashed) {
      this.burst(t, 470, 0.91, 1.03)
      this.burst(t + 0.048, 4430, 1.17, 0.39, -0.31)
      this.burst(t + 0.081, 3200, 1.26, 0.34, 0.37)
    }
    this.splashed = Boolean(fall?.splash)
  }
}
