import { clamp, mix, smooth, sin, cos, abs, min, max, exp, atan2, sqrt } from './mesh.js'
import { collision } from './traffic.js'
import { railAt } from './terrain.js'
import { road, length, width } from './road.js'
export const baseline = { assist: 0.29, grip: 0.91, drag: 1, traffic: true }
export class Ride {
  constructor() {
    Object.assign(this, {
      s: 0,
      x: 1.12,
      v: 10.5,
      heading: -0.13,
      lean: -0.49,
      rollRate: 0,
      slip: 0,
      tuck: 0,
      slide: 0,
      hand: -1,
      brake: 0,
      edge: 0,
      time: 0,
      peak: 10.5,
      longest: 0,
      skid: 0,
      slideDist: 0,
      impacts: 0,
      crash: null,
      load: 0,
    })
  }
  step(dt, input, setup) {
    if (this.crash) return
    const r = road(this.s),
      g = 9.81 / normGrade(r.grade),
      v = this.v
    const damp = (a, b, rate) => mix(a, b, 1 - exp(-rate * dt))
    const steer = input.steer,
      assist = setup.assist
    this.brake = damp(this.brake, +input.brake, 7)
    if (this.slide < 0.18 && input.slide) this.hand = Math.sign(steer || this.lean || r.k || 1)
    this.slide = damp(this.slide, input.slide ? smooth((v - 2) / 4) : 0, input.slide ? 8 : 5.7)
    const tucking = input.tuck && !input.brake && !input.slide
    this.tuck = damp(this.tuck, tucking ? 1 : 0, 8.5)
    // Board yaw is independent of the direction of travel during a check slide.
    const targetSlip = this.hand * (0.84 + 0.34 * abs(steer)) * this.slide
    this.slip = damp(this.slip, targetSlip, 10)
    const slip = abs(sin(this.slip)),
      off = abs(this.x) > width - 0.05
    const grip = setup.grip * g * (off ? 0.48 : 1) * (1 - 0.29 * slip)
    const forwardSpeed = (v * cos(this.heading)) / normGrade(r.grade) / max(0.65, 1 - this.x * r.k)
    const curveAccel = forwardSpeed * v * r.k
    // Assistance anticipates the road bend. The stabilising term counters yaw,
    // with the same acceleration limit as rider input. No position snapping.
    let ahead = road(this.s + v * 0.21)
    const follow = ahead.k * forwardSpeed * v
    const correction = assist * (follow - 0.73 * this.x * (1 - abs(steer)))
    let requested = steer * (8.1 - 1.7 * this.tuck) + correction - this.heading * v * (0.94 + 1.4 * assist)
    requested = clamp(requested, -grip * 1.12, grip * 1.12)
    const desired = atan2(requested, g) / 0.78
    this.rollRate += (110 * (desired - this.lean) - 17 * this.rollRate) * dt
    this.lean += this.rollRate * dt
    const load = g * Math.tan(this.lean * 0.78)
    this.load = clamp(abs(load) / grip)
    const lateral = clamp(load, -grip, grip) - g * r.bank
    // Net force along the velocity vector. Drag uses a posture-dependent CdA.
    // A relaxed coast is narrower than spreading out to brake or check speed.
    const ridingArea = mix(0.35, 0.235, this.tuck)
    const area = mix(ridingArea, 0.56, max(this.brake, this.slide)) + 0.17 * this.brake
    const aero = (0.5 * 1.19 * area * v * v * setup.drag) / 78
    const gravity = g * (r.grade * cos(this.heading) - r.bank * sin(this.heading))
    // Gentle turns cost little. Hard carves still scrub speed, and a bank
    // supporting the turn does not count as wheel load.
    const scrub = 0.008 * load * load * smooth(v / 7) + slip * setup.grip * g * 0.61
    const rolling = g * (0.011 + (off ? 0.22 * smooth(v / 6) : 0))
    const drag = aero + rolling + scrub + this.brake * 4.1
    // Arcade assist ramps with the rider's posture and the wheels regaining grip.
    // Cut it immediately when braking or sliding, even while the rider is still low.
    const drive = tucking && !off ? this.tuck * (1 - this.slide) * (1 - this.brake) : 0
    // Keep the strongest pull through 16 m/s, easing out completely by 29 m/s.
    const push = 2.8 * max(gravity, 0) * drive * (1 - smooth((v - 16) / 13))
    this.v = clamp(v + dt * (gravity + push - drag), 0, 40)
    this.heading = clamp(
      this.heading + dt * ((lateral - curveAccel) / max(v, 4)) * min(1, v / 3),
      -0.82,
      0.82,
    )
    this.x += this.v * sin(this.heading) * dt
    this.s = min(length, this.s + forwardSpeed * dt)
    const shoulder = abs(this.x) - width
    this.edge = clamp(shoulder * 5)
    // Once the wheels leave the shelf, preserve the exit speed and yaw for the fall.
    if (this.x < -4.74) this.crash = 'bank'
    else if (this.x > 4.64 && railAt(this.s)) this.crash = 'rail'
    else if (this.x > 5.0) this.crash = 'cliff'
    else if (setup.traffic && collision(this)) this.crash = 'traffic'
    if (this.crash) this.impacts++
    this.time += dt
    this.peak = max(this.peak, this.v)
    if (slip > 0.32) {
      this.skid += this.v * dt
      this.slideDist += this.v * dt
      this.longest = max(this.longest, this.skid)
    } else this.skid = 0
  }
}
function normGrade(x) {
  return sqrt(1 + x * x)
}
