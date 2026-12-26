// Resolve gravity along the physical right edge of the current screen.
// WebKit and other engines may report opposite signs for a face-up phone.
export function tiltAngle(event, degrees) {
  const g = event.accelerationIncludingGravity
  if (!g || ![g.x, g.y, g.z].every(Number.isFinite)) return null
  const [x, y, z] = ['x', 'y', 'z'].map((key) => g[key] - (event.acceleration?.[key] ?? 0))
  const magnitude = Math.hypot(x, y, z)
  if (!Number.isFinite(magnitude) || magnitude < 5 || magnitude > 15) return null
  const a = (degrees * Math.PI) / 180
  const lateral = x * Math.cos(a) - y * Math.sin(a)
  const vertical = x * Math.sin(a) + y * Math.cos(a)
  const sign = vertical + z < 0 ? 1 : -1
  return (Math.atan2(sign * lateral, Math.hypot(vertical, z)) * 180) / Math.PI
}
export class Tilt {
  state = 'off'
  generation = 0
  steer = 0
  constructor(device, status) {
    this.device = device
    this.status = status
    this.motion = (event) => this.sample(event, this.device.performance.now())
  }
  set(state) {
    this.state = state
    this.status(state)
  }
  stop(state = 'off') {
    this.generation++
    this.device.removeEventListener('devicemotion', this.motion)
    clearTimeout(this.timer)
    this.steer = 0
    this.set(state)
  }
  async enable() {
    this.stop()
    const gen = this.generation
    const motion = this.device.DeviceMotionEvent
    if (!motion || !this.device.isSecureContext) return this.stop('unavailable')
    this.set('asking')
    try {
      const grant =
        typeof motion.requestPermission === 'function' ? await motion.requestPermission() : 'granted'
      if (gen !== this.generation) return
      if (grant !== 'granted') return this.stop('denied')
      this.device.addEventListener('devicemotion', this.motion)
      this.center()
    } catch {
      if (gen === this.generation) this.stop('denied')
    }
  }
  angle() {
    return this.device.screen?.orientation?.angle ?? this.device.orientation ?? 0
  }
  center(delay = 0) {
    this.rotation = this.angle()
    this.since = this.device.performance.now() + delay
    this.steer = 0
    this.total = this.count = 0
    this.set('centering')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.stop('unavailable'), 3000 + delay)
  }
  sample(event, now) {
    if (this.device.document?.hidden) return
    if (this.angle() !== this.rotation) this.center(320)
    if (now < this.since) return
    const angle = tiltAngle(event, this.rotation)
    if (angle == null) return
    const dt = now - (this.last ?? now)
    this.last = now
    if (this.state === 'centering') {
      this.total += angle
      this.count++
      if (now - this.since < 360 || this.count < 4) return
      clearTimeout(this.timer)
      this.neutral = this.total / this.count
      this.filtered = 0
      this.set('on')
    }
    this.filtered += (angle - this.neutral - this.filtered) * (1 - Math.exp(-Math.min(dt, 80) / 62))
    const amount = Math.min(1, Math.max(0, (Math.abs(this.filtered) - 2.5) / 21))
    this.steer = Math.sign(this.filtered) * amount * (0.74 + 0.26 * amount)
  }
  read(now) {
    if (this.state !== 'on') return 0
    if (now - this.last > 350) {
      this.filtered = this.steer = 0
      return 0
    }
    return this.steer
  }
}
export function setupTilt($) {
  const hints = {
    off: 'Use device motion to carve. Hold your phone steady when you turn it on.',
    asking: 'Allow motion access to steer by tilting.',
    centering: 'Hold still in your riding position…',
    on: 'Tilt left or right to carve. Tap Recenter to set a new neutral position.',
    denied: 'Motion access was denied. You can still steer with the arrows.',
    unavailable: 'No motion data. Open the HTTPS game on your phone or use the arrows.',
  }
  $('tiltOptions').hidden = !(navigator.maxTouchPoints || matchMedia('(pointer: coarse)').matches)
  const tilt = new Tilt(window, (state) => {
    const active = ['on', 'asking', 'centering'].includes(state)
    $('tiltHint').textContent = hints[state]
    $('tiltMeter').hidden = state !== 'on'
    $('tiltOn').disabled = active
    for (const [id, selected] of [
      ['tiltOff', !active],
      ['tiltOn', active],
    ]) {
      $(id).classList.toggle('selected', selected)
      $(id).setAttribute('aria-pressed', String(selected))
    }
  })
  $('tiltOn').onclick = () => tilt.enable()
  $('tiltOff').onclick = () => tilt.stop()
  $('recenter').onclick = () => tilt.center()
  window.addEventListener('pagehide', () => tilt.stop())
  tilt.stop()
  return tilt
}
