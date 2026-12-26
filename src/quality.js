// Keep the simulation at 120 Hz. Only change the number of pixels we shade.
export function phoneGraphics(device) {
  return (
    device.navigator.maxTouchPoints > 0 &&
    (device.matchMedia('(pointer: coarse)').matches ||
      /iPhone|iPad|iPod/.test(device.navigator.userAgent) ||
      device.navigator.platform === 'MacIntel')
  )
}
export class Resolution {
  constructor(mobile) {
    this.mobile = mobile
    this.level = 0
    this.reset()
  }
  reset() {
    this.elapsed = this.frames = this.good = this.slow = 0
  }
  sample(dt) {
    if (!this.mobile) return
    if (!(dt > 0 && dt < 0.25)) return this.reset()
    this.elapsed += dt
    this.frames++
    if (this.elapsed < 0.8) return
    const ms = (1000 * this.elapsed) / this.frames
    this.elapsed = this.frames = 0
    this.slow = ms > 24 ? this.slow + 1 : 0
    this.good = ms < 18.5 ? this.good + 1 : 0
    // Ignore isolated stutters and don't ping-pong around a frame-rate boundary.
    if (this.level < 2 && (ms > 36 || this.slow >= 2)) {
      this.level++
      this.reset()
    } else if (this.level > 0 && this.good >= 9) {
      this.level--
      this.reset()
    }
  }
  scale(w, h, dpr) {
    if (!this.mobile) return Math.min(dpr, 2, Math.sqrt(2480000 / (w * h)))
    const factor = [1, 0.82, 0.68][this.level]
    return Math.min(dpr, 1.25, Math.sqrt(520000 / (w * h))) * factor
  }
}
