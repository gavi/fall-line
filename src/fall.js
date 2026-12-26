import {
  add,
  sub,
  up,
  mul,
  norm,
  cross,
  dot,
  lerp,
  shift,
  forward,
  side,
  sin,
  cos,
  clamp,
  max,
  min,
  smooth,
  random,
} from './mesh.js'
import { stopping, lane } from './traffic.js'
import { road } from './road.js'
import { CrashBody } from './articulation.js'
import { releasePose, boardFrame, fallingRider } from './rider.js'
import { Terrain } from './terrain.js'
const len = (v) => Math.sqrt(dot(v, v))

const mv = (a, b, s) => {
  a[0] += b[0] * s
  a[1] += b[1] * s
  a[2] += b[2] * s
}

// Articulated rider and independent position-based deck.
// The deck is a separate four-point rigid frame, released as the trucks snag.
export class Fall {
  constructor(p, clock = 0) {
    const b = boardFrame(p)
    this.release = releasePose(p, clock, b)
    const j = (this.j = this.release.j)
    this.kind = p.crash
    this.cliff = p.crash === 'cliff'
    this.rail = p.crash === 'rail'
    this.traffic = p.crash === 'traffic'
    this.deflect = p.x > lane ? 1 : -1
    const r = road(p.s)
    this.terrain = new Terrain(p.s)
    this.origin = r.at(p.x)
    this.startY = j.hip[1]
    this.time = 0
    this.down = 0
    this.hit = 0
    this.rng = random(926 + Math.floor(p.s * 27))
    this.particles = []
    this.nodes = {}
    this.links = []
    this.F = forward(r.t + p.heading)
    this.R = side(r.t + p.heading)
    this.wall = side(r.t)
    this.s = p.s
    this.speed = p.v
    const into = dot(this.F, this.wall) * p.v
    const exit = mul(norm(shift(this.F, up, -r.grade * cos(p.heading) + r.bank * sin(p.heading))), p.v)
    const axis = add(
      mul(this.R, -min(2.08, 0.49 + p.v * 0.085)),
      mul(this.F, this.cliff ? 0.52 + Math.abs(into) * 0.095 : -1.02),
    )
    const offRoad = this.rail ? -1 : 1
    const velocity = this.cliff
      ? shift(exit, this.wall, 1.6)
      : shift(mul(exit, 0.76), this.wall, -into * 1.13 + offRoad * 1.84)
    velocity[1] += this.rail ? 1.8 : this.cliff ? 0.79 : 1.18
    const carKick = add(mul(r.F, -12.7), mul(this.wall, 3.7 * this.deflect))
    carKick[1] += 3.76
    this.human = new CrashBody(
      j,
      this.traffic ? carKick : velocity,
      axis,
      r.U,
      this.traffic ? this.deflect : this.cliff || this.rail ? 1 : -1,
    )
    this.release.align(this.human.pose)
    const node = (id) => {
      const spin = cross(add(mul(this.F, 6), mul(this.R, 5)), sub(j[id], b.origin))
      let v = add(
        this.cliff
          ? shift(mul(exit, 0.71), this.wall, 1.06)
          : shift(mul(exit, 0.76 * 0.71), this.wall, -into * 1.13 * 0.71 + offRoad * 2.4),
        spin,
      )
      v[1] += 1.15
      if (this.traffic) {
        v = add(add(mul(r.F, -13.4), mul(this.wall, -4.2 * this.deflect)), mul(spin, 0.85))
        v[1] += 1.16
      }
      this.nodes[id] = { p: j[id], rad: 0.081, v, id }
    }
    Object.assign(j, {
      nose: b.map([0, 0.074, -0.49]),
      tail: b.map([0, 0.074, 0.49]),
      left: b.map([-0.16, 0.074, 0]),
      right: b.map([0.16, 0.074, 0]),
    })
    const board = ['nose', 'tail', 'left', 'right']
    for (const name of board) node(name)
    board.forEach((a, i) =>
      board.slice(i + 1).forEach((b) => {
        this.links.push({ a: this.nodes[a], b: this.nodes[b], length: len(sub(j[a], j[b])) })
      }),
    )
    this.all = Object.values(this.nodes)
    this.center = lerp(j.hip, j.head, 0.31)
    this.burst(this.origin, 20, 3.5)
  }
  burst(point, n, speed) {
    const r = this.rng
    for (let i = 0; i < n && this.particles.length < 62; i++) {
      let v = [(r() - 0.5) * speed * 2, speed * (0.2 + 0.9 * r()), (r() - 0.5) * speed * 2]
      this.particles.push({ p: [...point], v, life: 0.19 + r() * 0.45, r: 0.009 + 0.036 * r() })
    }
  }
  step(dt) {
    this.time += dt
    if (this.splash) {
      this.splash += dt
      this.hit = 0
      for (const bit of this.particles) {
        mv(bit.p, bit.v, dt)
        bit.v[1] -= 9.81 * dt
        bit.life -= dt
      }
      this.particles = this.particles.filter((p) => p.life > 0)
      this.done = this.splash > 1.36
      return
    }
    const surface = (p, rad) => {
      const { h, normal } = this.terrain.sample(p)
      const boundary = { normal, base: [p[0], h, p[2]], grip: this.cliff ? 0.29 : 0.46 }
      if (this.traffic && this.time < 1.2 && p[1] < this.origin[1] + 1.46) {
        boundary.wall = mul(this.F, -1)
        boundary.distance = 0.33 - stopping(this.time) - dot(sub(p, this.origin), this.F) - rad
      } else if (
        !this.traffic &&
        !this.cliff &&
        this.time < 1.15 &&
        (!this.rail || p[1] < this.origin[1] + 0.86)
      ) {
        boundary.wall = mul(this.wall, this.rail ? -1 : 1)
        boundary.distance = 0.19 + dot(sub(p, this.origin), boundary.wall) - rad
      }
      if (boundary.distance > 0.36) boundary.wall = null
      return boundary
    }
    this.human.step(dt, surface)
    this.hit = this.human.hit
    let contact = this.human.contact
    for (const a of this.all) {
      a.last = [...a.p]
      a.contact = null
      a.v[1] -= 9.81 * dt
      a.v = mul(a.v, 1 - dt * 0.034)
      mv(a.p, a.v, dt)
      a.surface = surface(a.p, a.rad)
      a.start = [...a.p]
    }
    for (let pass = 0; pass < 8; pass++) {
      for (const { a, b, length } of this.links) {
        const sep = sub(b.p, a.p),
          L = len(sep)
        if (L < 0.000001) continue
        const delta = (0.5 * (L - length)) / L
        mv(a.p, sep, delta)
        mv(b.p, sep, -delta)
      }
      for (const a of this.all) {
        const { normal, base, wall, distance } = a.surface
        const penetration = a.rad - dot(sub(a.p, base), normal)
        if (penetration > 0) {
          mv(a.p, normal, penetration)
          a.contact = normal
        }
        if (wall) {
          const gap = distance + dot(sub(a.p, a.start), wall)
          if (gap < 0) {
            mv(a.p, wall, -gap)
            a.contact = wall
          }
        }
      }
    }
    for (const a of this.all) {
      let v = mul(sub(a.p, a.last), 1 / dt)
      if (a.contact) {
        let n = a.contact,
          vn = dot(v, n),
          impact = max(0, -dot(a.v, n))
        let tangent = shift(v, n, -vn)
        const friction = clamp(1 - (0.27 * (impact + 0.051)) / (len(tangent) + 0.001))
        v = shift(mul(tangent, friction), n, max(0.38 * max(0, impact - 0.74), min(vn, 0.32)))
        if (impact > this.hit) {
          this.hit = impact
          contact = a.p
        }
      }
      a.v = mul(v, min(1, max(32, this.speed + 6) / max(0.0001, len(v))))
    }
    if (this.hit > 3.4) this.burst(contact, min(18, this.hit * 1.6), min(3.7, this.hit * 0.43))
    for (const b of this.particles) {
      b.v[1] -= 12 * dt
      mv(b.p, b.v, dt)
      b.life -= dt
    }
    this.particles = this.particles.filter((p) => p.life > 0)
    const target = lerp(this.j.hip, this.j.head, 0.32)
    this.center = lerp(this.center, target, 1 - Math.exp(-dt * 23))
    this.down = max(this.down, this.startY - this.j.hip[1])
    this.velocity = len(this.human.points.hip.v)
    this.quiet = this.velocity < 0.68 ? (this.quiet || 0) + dt : 0
    const water = Object.values(this.human.points).some((n) => n.p[1] < 0.3)
    if (water) {
      this.splash = 0.001
      this.hit = 17
      this.particles = []
      this.burst(this.j.hip, 62, 4.2)
      for (const bit of this.particles) {
        bit.life += 0.49
        bit.r *= 1.42
        bit.v[1] *= 1.27
      }
    }
    this.done = (this.time > 2.6 && this.quiet > 0.58) || this.time > 32
  }
  mesh(clock, target) {
    const m = fallingRider(this.j, clock, this.release.blend(this.human.pose, this.time), target)
    m.map = null
    m.mat = this.splash ? 13 : 4
    if (this.splash) {
      let a = this.splash
      for (let i = 1; i < m.n; i += 12) m.data[i] -= a * 2.67
    }
    for (const bit of this.particles) {
      let t = bit.r * clamp(bit.life * 6)
      m.oval(bit.p, t, t * 0.6, t * 0.76, this.splash ? [0.75, 0.92, 1.04] : 0xba8c58, 4, 2)
    }
    return m
  }
  camera(initial, clock) {
    let t = this.time,
      blend = smooth(t / 0.64)
    const high = smooth((t - 0.1) / 1.5)
    const distance = 3.45 + high * (this.cliff ? 1.34 : 1.3)
    const above = 1.17 + high * (this.cliff ? 3.51 : this.traffic ? 2.69 : 1.49)
    // Follow from above and behind. Move out over the water as the slope steepens.
    let boom = shift(mul(this.F, -distance), this.R, (this.cliff ? 1.96 : 1.1) * high)
    if (!this.cliff) {
      const where = road(this.s + dot(sub(this.center, this.origin), this.F))
      const mid = where.p
      const across = side(where.t)
      const offset = dot(sub(add(boom, this.center), mid), across)
      // A car or rail can still throw the rider through the roadside brush.
      // Ease off the road constraint before the tree line hides the descent.
      const follow = smooth((dot(sub(this.center, mid), across) - 4.6) / 3.4)
      boom = shift(boom, across, (clamp(offset, -1.4, 1.4) - offset) * (1 - follow))
    }
    let eye = shift(add(this.center, boom), up, above)
    const start = shift(initial.eye, this.F, t * (this.traffic ? -11 : this.speed * 0.84))
    eye = lerp(start, eye, blend)
    // Lift the camera above any intervening ledge.
    for (const u of [1, 0.73, 0.46, 0.21]) {
      const sight = lerp(this.center, eye, u)
      eye[1] += max(0, (this.terrain.sample(sight).h + 0.57 * u - sight[1]) / u)
    }
    let look = norm(lerp(initial.look, norm(sub(this.center, eye)), smooth(t / 0.38)))
    const bank = 0.118 * Math.exp(-t * 2.1) * sin(t * 14)
    return {
      eye,
      look,
      up: shift(up, this.R, bank),
      speed: Math.min(10, this.velocity || 0),
      time: clock,
      fov: initial.fov * (1 - blend) + blend * 0.96,
    }
  }
}
