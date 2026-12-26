// Generalized coordinates for a falling skater. The six free coordinates
// move the pelvis. Everything downstream is a bounded rotation about a
// parent axis, including two single-axis hinges on each side.
import {
  add,
  sub,
  mul,
  shift,
  lerp,
  dot,
  cross,
  norm,
  up,
  right,
  cos,
  sin,
  clamp,
  smooth,
  min,
  max,
} from './mesh.js'
import { body, eachSide, len } from './pose.js'
const rad = Math.PI / 180,
  { atan2, acos, sqrt, abs, exp } = Math
const asin = (x) => Math.asin(clamp(x, -1, 1))
const rot = (a, b, t) => add(mul(a, cos(t)), mul(b, sin(t)))
const off = (v, k) => shift(v, k, -dot(v, k))
const turn = (p, k, t) => shift(rot(p, cross(k, p), t), k, dot(p, k) * (1 - cos(t)))
const back = [0, 0, 1]
const size = 6 + 5 + 2 * (5 + 6),
  vec = () => new Float64Array(size)
const product = (x, y) => {
  let a = 0
  for (let i = 0; i < size; i++) a += x[i] * y[i]
  return a
}
const push = (x, y, k) => {
  for (let i = 0; i < size; i++) x[i] += y[i] * k
}

// Cholesky factor once per step. Reuse the factor for the inertial
// velocity, the response to each terrain contact and each joint stop.
function factor(M) {
  for (let i = 0; i < size; i++) {
    const a = M[i]
    for (let j = 0; j <= i; j++) {
      const b = M[j]
      let x = a[j]
      for (let k = 0; k < j; k++) x -= a[k] * b[k]
      a[j] = i === j ? sqrt(max(1e-10, x)) : x / b[j]
    }
  }
  return (b) => {
    const v = vec()
    for (let i = 0; i < size; i++) {
      let x = b[i]
      for (let j = 0; j < i; j++) x -= M[i][j] * v[j]
      v[i] = x / M[i][i]
    }
    for (let i = size - 1; i >= 0; i--) {
      let x = v[i]
      for (let j = i + 1; j < size; j++) x -= M[j][i] * v[j]
      v[i] = x / M[i][i]
    }
    return v
  }
}

function initialAngles(j, d, arm, [R, U, B]) {
  const [p, q, r] = (arm ? ['s', 'e', 'w'] : ['p', 'k', 'f']).map((k) => j[k + d])
  const upper = norm(sub(q, p)),
    lower = norm(sub(r, q))
  const flex = atan2(-dot(upper, B), -dot(upper, U))
  const out = asin(d * dot(upper, R))
  const front = rot(mul(B, -1), U, flex)
  const bend = mul(norm(off(lower, upper)), arm ? 1 : -1)
  const swivel = atan2(d * dot(bend, cross(upper, front)), dot(bend, front))
  const hinge = acos(clamp(dot(upper, lower), -1, 1))
  return [flex, out, swivel, hinge]
}

export class CrashBody {
  constructor(j, velocity, spin, deckUp, side) {
    this.j = j
    this.hip = [...j.hip]
    this.side = side
    this.time = 0
    this.shock = 0
    this.v = vec()
    this.v.set([...velocity, ...spin])
    this.parts = {}
    this.joints = Array(6).fill(null)
    const joint = (name, value, lo, hi, speed, inertia, k, c) => {
      const i = this.joints.length
      const q = { i, name, value, lo: lo * rad, hi: hi * rad, speed, inertia, k, c }
      this.joints.push(q)
      this.parts[name] = q
    }
    const mid = lerp(j.s1, j['s-1'], 0.5)
    const X = norm(sub(j.s1, j['s-1'])),
      Y = norm(sub(mid, j.hip)),
      Z = norm(cross(X, Y))
    const x = norm(sub(j.p1, j['p-1'])),
      z = norm(cross(x, lerp(Y, deckUp, 0.56))),
      y = cross(z, x)
    this.root = [x, y, z]
    const roll = atan2(-dot(Y, x), dot(Y, y)),
      flex = asin(-dot(Y, z)),
      r = rot(x, y, roll),
      b = cross(r, Y)
    const twist = atan2(-dot(X, b), dot(X, r))
    const neck = norm(sub(j.head, mid))
    joint('bank', roll, -31, 31, 5, 0.14, 270, 27)
    joint('spine', flex, -15, 46, 5.6, 0.15, 305, 31)
    joint('turn', twist, -42, 42, 6, 0.082, 168, 19)
    joint('tilt', atan2(-dot(neck, X), dot(neck, Y)), -27, 27, 6, 0.021, 41, 4.6)
    joint('nod', asin(-dot(neck, Z)), -22, 47, 6, 0.024, 48, 4.9)
    for (let d of eachSide) {
      const [a, o, t, k] = initialAngles(j, d, false, this.root)
      joint('hip' + d, a, -22, 119, 8, 0.074, 114, 13)
      joint('spread' + d, o, -12, 43, 5.8, 0.066, 124, 15)
      joint('thigh' + d, t, -29, 45, 5.7, 0.028, 52, 5)
      joint('knee' + d, k, 5, 137, 10, 0.042, 63, 6.7)
      joint('ankle' + d, (d > 0 ? 26 : 10) * rad, -33, 29, 6, 0.009, 17, 1.05)
      const [f, s, u, e] = initialAngles(j, d, true, [X, Y, Z])
      joint('shoulder' + d, f, -51, 148, 9, 0.029, 43, 4.7)
      joint('reach' + d, s, -21, 77, 8, 0.018, 58, 5.7)
      joint('arm' + d, u, -76, 59, 7.4, 0.009, 19, 1.57)
      joint('elbow' + d, e, 6, 142, 11, 0.012, 25, 2.05)
      joint('palm' + d, 1, -17, 161, 8, 0.0028, 4.6, 0.23)
      joint('wrist' + d, 0, -42, 37, 7.2, 0.0026, 4.1, 0.2)
    }
    this.points = {}
    this.shape()
    this.jacobians()
    this.capture()
  }
  // Assemble the skeleton and record the world axes and pivots for this step.
  // A particle responds only to rotations on its own branch of the tree.
  shape() {
    const j = this.j,
      h = (j.hip = this.hip),
      [x, y, z] = this.root
    const hands = {},
      feet = {}
    const pivot = (name, p, axis, parent) => {
      const a = this.parts[name]
      a.p = p
      a.axis = axis
      a.parent = parent
      return a
    }
    const point = (name, p, mass, r, q = null) => {
      const t = (this.points[name] ??= { mass, r, J: [vec(), vec(), vec()] })
      t.p = p
      t.link = q
    }
    point('hip', h, 9, 0.134)
    const B = pivot('bank', h, z, null),
      R = rot(x, y, B.value),
      U = rot(y, x, -B.value)
    const C = pivot('spine', h, mul(R, -1), B),
      Y = rot(U, z, -C.value),
      Z0 = cross(R, Y)
    const T = pivot('turn', h, Y, C),
      X = rot(R, Z0, -T.value),
      Z = cross(X, Y)
    const mid = shift(h, Y, body.torso)
    point('waist', shift(h, Y, 0.142), 6, 0.139, C)
    point('chest', shift(h, Y, 0.359), 11, 0.142, T)
    const L = pivot('tilt', mid, Z, T),
      hx = rot(X, Y, L.value),
      hy = rot(Y, X, -L.value)
    const N = pivot('nod', mid, mul(hx, -1), L)
    const hu = rot(hy, Z, -N.value),
      hz = cross(hx, hu)
    j.head = shift(mid, hu, body.headRise)
    point('head', j.head, 5.2, 0.131, N)
    const head = { x: hx, y: rot(hu, hz, 0.21), z: rot(hz, hu, -0.21) }
    this.pose = { head, hands, feet, pelvis: this.root }
    this.chest = [X, Y, Z]
    for (const d of eachSide) {
      const hip = (j['p' + d] = shift(h, x, d * body.pelvis * 0.5))
      const shoulder = (j['s' + d] = shift(mid, X, d * body.shoulders * 0.5))
      point('seat' + d, hip, 2, 0.099)
      point('s' + d, shoulder, 3.1, 0.09, T)
      for (const arm of [false, true]) {
        const [r, u, b] = arm ? this.chest : this.root
        const start = arm ? shoulder : hip
        const A = pivot((arm ? 'shoulder' : 'hip') + d, start, r, arm ? T : null)
        const down = rot(mul(u, -1), b, -A.value),
          front = cross(r, down)
        const O = pivot((arm ? 'reach' : 'spread') + d, start, mul(front, -d), A)
        const upper = rot(down, r, d * O.value),
          out = cross(upper, front)
        const Q = pivot((arm ? 'arm' : 'thigh') + d, start, mul(upper, d), O)
        const E = rot(front, out, d * Q.value),
          H = cross(upper, E)
        const joint = (j[(arm ? 'e' : 'k') + d] = shift(start, upper, arm ? body.upperArm : body.thigh))
        const sign = arm ? 1 : -1
        const K = pivot((arm ? 'elbow' : 'knee') + d, joint, mul(H, sign), Q)
        const lower = rot(upper, E, sign * K.value),
          face = cross(H, lower)
        const end = (j[(arm ? 'w' : 'f') + d] = shift(joint, lower, arm ? body.forearm : body.shin))
        point(
          (arm ? 'upper' : 'quad') + d,
          lerp(start, joint, 0.51),
          arm ? 1.45 : 4.7,
          arm ? 0.062 : 0.095,
          O,
        )
        point((arm ? 'e' : 'k') + d, joint, arm ? 0.81 : 3.5, arm ? 0.049 : 0.083, O)
        point((arm ? 'fore' : 'calf') + d, lerp(joint, end, 0.5), arm ? 0.95 : 2.1, arm ? 0.045 : 0.07, K)
        point((arm ? 'w' : 'f') + d, end, arm ? 0.39 : 1.06, arm ? 0.042 : 0.078, K)
        if (arm) {
          const P = pivot('palm' + d, end, mul(lower, -d), K)
          const palm = rot(face, H, -d * P.value)
          const W = pivot('wrist' + d, end, cross(lower, palm), P)
          const finger = rot(lower, palm, W.value)
          const normal = rot(palm, lower, -W.value)
          hands[d] = { finger, normal, curl: this.curl ?? 0.35 }
          point('hand' + d, shift(shift(end, finger, 0.086), normal, 0.013), 0.46, 0.05, W)
          point('tips' + d, shift(shift(end, finger, 0.143), normal, 0.026), 0.09, 0.029, W)
        } else {
          const F = pivot('ankle' + d, end, H, K)
          const toe = rot(face, lower, -F.value),
            soleUp = cross(H, toe)
          const root = shift(end, soleUp, -body.ankle - body.sole)
          feet[d] = { root, toe, across: H, up: soleUp }
          point('toe' + d, shift(shift(root, toe, 0.147), soleUp, 0.049), 0.63, 0.05, F)
          point('heel' + d, shift(shift(root, toe, -0.04), soleUp, 0.043), 0.35, 0.046, F)
        }
      }
    }
  }
  jacobians() {
    for (const a of Object.values(this.points)) {
      const [X, Y, Z] = a.J
      X[0] = Y[1] = Z[2] = 1
      const [x, y, z] = sub(a.p, this.hip)
      Y[3] = -z
      Z[3] = y
      X[4] = z
      Z[4] = -x
      X[5] = -y
      Y[5] = x
      for (let q = a.link; q; q = q.parent) {
        const axis = cross(q.axis, sub(a.p, q.p))
        X[q.i] = axis[0]
        Y[q.i] = axis[1]
        Z[q.i] = axis[2]
      }
    }
  }
  capture() {
    for (const a of Object.values(this.points)) a.v = a.J.map((row) => product(row, this.v))
  }
  // The first step off the board is asymmetric. Brace toward an approaching
  // surface, protect the head on impact, then let stiffness subside.
  response(dt, surface) {
    const chest = this.points.chest
    const v = chest.v
    const gap = dot(sub(chest.p, surface.base), surface.normal) - chest.r
    const approach = max(0, -dot(v, surface.normal))
    const incoming =
      smooth((0.61 + 0.33 * approach - gap) / (0.47 + 0.24 * approach)) * smooth((approach - 0.72) / 3.3)
    const front = dot(surface.normal, this.chest[2])
    const elapsed = this.time
    // The relative wind and orientation change during a tumble. The rider
    // reaches toward the falling side or shields the helmet when head first.
    const wind = norm(v)
    const falling = smooth((-v[1] - 2.1) / 6.2) * smooth((gap - 0.26) / 1.5)
    const faceFirst = dot(wind, mul(this.chest[2], -1))
    const sideways = dot(wind, this.chest[0])
    const headFirst = dot(wind, this.chest[1])
    const first = 1 - smooth((elapsed - 0.23) / 0.52)
    const reach = incoming * smooth((front + 0.3) / 0.9)
    this.shock *= exp(-dt * 4.1)
    const guard = max(this.shock, incoming * 0.88)
    const active = max(first, smooth((len(v) - 0.62) / 7), guard)
    const air = falling * (1 - guard) * (1 - first)
    const shield = air * smooth((headFirst + 0.04) / 0.85)
    const spread = air * smooth((faceFirst + 0.52) / 1.35)
    this.curl = clamp(0.52 + 0.41 * this.shock - 0.39 * reach - 0.26 * first)
    const set = (key, target, strength = 1) => {
      const q = this.parts[key]
      q.target = clamp(target * rad, q.lo, q.hi)
      q.gain = (0.13 + 0.87 * active) * strength
    }
    const side = this.side
    set('bank', side * (first * 8 - guard * 9) - air * sideways * 12)
    set('spine', 9 + 7 * first + 22 * guard + shield * 12 - 8 * spread)
    set('turn', side * (4 + 18 * first - 17 * guard) + air * (14 * faceFirst - 12 * sideways))
    set('tilt', side * (3 + 11 * guard))
    set('nod', 14 + 24 * guard + 4 * first + 14 * shield - 16 * spread)
    for (const d of eachSide) {
      const leading = d === side
      const stagger = leading ? 1 : -1
      const step = 1 - smooth((elapsed - (leading ? 0.24 : 0.38)) / 0.54)
      const cover = guard * (1 - reach * 0.85)
      const catchSide = air * d * sideways
      const scissor = air * stagger * (13 * headFirst - 21 * faceFirst)
      const raise = spread * (leading ? 39 : 25) + shield * (leading ? 61 : 42)
      set(
        'hip' + d,
        24 +
          stagger * 9 +
          step * (leading ? 8 : -23) +
          guard * (leading ? 40 : 29) +
          scissor +
          11 * shield -
          9 * catchSide,
      )
      set('spread' + d, 8 + step * (leading ? 11 : 6) + 3 * guard + spread * 11 - catchSide * 6)
      set('thigh' + d, 6 + step * stagger * 9 + catchSide * 12)
      set(
        'knee' + d,
        39 -
          stagger * 10 +
          step * (leading ? -12 : 19) +
          guard * 39 -
          scissor * 0.5 +
          shield * 18 +
          catchSide * 14,
      )
      set('ankle' + d, -12 + step * stagger * 9 + guard * 10)
      set(
        'shoulder' + d,
        19 +
          first * (leading ? 41 : 3) +
          cover * (leading ? 44 : 33) +
          reach * (leading ? 65 : 49) +
          raise +
          19 * catchSide,
      )
      set(
        'reach' + d,
        17 +
          first * (leading ? 14 : 36) -
          cover * 4 -
          reach * 7 +
          spread * 26 +
          catchSide * 13 +
          air * (leading ? 4 : -6),
      )
      set(
        'arm' + d,
        -28 +
          first * (leading ? 8 : 14) -
          cover * 14 -
          reach * 6 +
          spread * 26 -
          shield * 16 -
          11 * catchSide,
      )
      set(
        'elbow' + d,
        62 -
          first * (leading ? 34 : 19) +
          cover * 57 -
          reach * 41 +
          shield * 36 -
          spread * 24 -
          catchSide * 18 +
          stagger * air * 8,
      )
      set('palm' + d, 61 + first * 24 + reach * 70 - cover * 24 + spread * 43 - shield * 16)
      set('wrist' + d, 7 - first * 11 - reach * 35 + this.shock * 11)
    }
  }
  step(dt, environment) {
    this.time += dt
    this.jacobians()
    const pts = this.points
    const points = Object.values(pts)
    const contacts = []
    for (const a of points) {
      a.ground = environment(a.p, a.r)
      const delta = dot(sub(a.p, a.ground.base), a.ground.normal) - a.r
      if (delta < 0.09 + len(a.v) * dt) contacts.push([a, null, a.ground.normal, delta])
      if (a.ground.wall) contacts.push([a, null, a.ground.wall, a.ground.distance])
    }
    this.response(dt, pts.chest.ground)
    // Keep wrists, knees and the two sides of the body from crossing through
    // one another. Paired impulses conserve the system's linear momentum.
    const avoid = (i, j) => {
      const a = pts[i],
        b = pts[j],
        n = sub(a.p, b.p),
        dist = len(n),
        gap = dist - a.r - b.r
      if (gap < 0.065 && dist > 0.0001) contacts.push([a, b, mul(n, 1 / dist), gap])
    }
    for (const d of eachSide) {
      for (const i of ['hand', 'w', 'fore', 'e']) {
        const a = i + d
        for (const b of ['head', 'chest', 'waist', 'hip', 'k' + d, 'k' + -d]) avoid(a, b)
      }
      for (const i of ['quad', 'k', 'calf', 'f', 'toe', 'hand', 'w', 'fore'])
        if (d > 0) avoid(i + d, i + -d)
      for (const b of ['head', 'chest', 'waist']) avoid('k' + d, b)
      avoid('calf' + d, 'k' + -d)
      avoid('toe' + d, 'calf' + -d)
    }
    // Project free particle velocities onto the articulated body's tangent
    // space. Implicit joint springs and rotational inertia regularize the solve.
    const M = Array.from({ length: size }, vec),
      rhs = vec()
    for (const a of points) {
      // Drag is stronger on the lighter extremities. This also damps spin.
      const drag = 0.023 + len(a.v) * (0.0016 + 0.0015 / sqrt(a.mass))
      for (let k = 0; k < 3; k++) {
        const row = a.J[k],
          momentum = (a.v[k] * (1 - drag * dt) - (k === 1 ? 9.81 * dt : 0)) * a.mass
        for (let i = 0; i < size; i++)
          if (row[i]) {
            rhs[i] += row[i] * momentum
            const e = row[i] * a.mass,
              A = M[i]
            for (let l = 0; l <= i; l++) A[l] += e * row[l]
          }
      }
    }
    for (let i = 3; i < size; i++) {
      const q = this.joints[i]
      const inertia = q ? q.inertia : 0.24
      M[i][i] += inertia
      rhs[i] += inertia * this.v[i]
      if (!q) continue
      const k = q.k * q.gain
      M[i][i] += dt * (q.c * (0.58 + 0.42 * q.gain) + dt * k)
      rhs[i] += dt * k * (q.target - q.value)
    }
    const solve = factor(M),
      v = (this.v = solve(rhs))
    const limits = []
    for (let i = 3; i < size; i++) {
      const q = this.joints[i]
      const lo = q ? max(-q.speed, min(0, (q.lo - q.value) / dt)) : -8.2
      const hi = q ? min(q.speed, max(0, (q.hi - q.value) / dt)) : 8.2
      limits.push({ i, lo, hi })
    }
    function constraint(a, b, n) {
      const row = vec()
      for (let k = 0; k < 3; k++) {
        push(row, a.J[k], n[k])
        if (b) push(row, b.J[k], -n[k])
      }
      const dir = solve(row)
      return { row, dir, eff: 1 / max(0.001, product(row, dir)), impulse: 0 }
    }
    const rows = []
    this.hit = 0
    for (const [a, b, n, gap] of contacts) {
      const c = constraint(a, b, n)
      const vn = product(c.row, v)
      if (gap > 0 && gap > dt * (1.5 - vn)) continue
      const bounce = b ? 0 : 0.14 * max(0, -vn - 1.1)
      const target = gap > 0 ? -gap / dt : min(2, (-0.31 * gap) / dt)
      c.target = gap + dt * vn < 0 ? max(bounce, target) : target
      c.a = a
      c.b = b
      c.vn = vn
      if (!b) {
        const x = norm(cross(n, abs(n[1]) > 0.9 ? right : up))
        c.tangent = [constraint(a, b, x), constraint(a, b, cross(n, x))]
      }
      rows.push(c)
    }
    function apply(c, goal, lo, hi) {
      const next = clamp(c.impulse + (goal - product(c.row, v)) * c.eff, lo, hi)
      push(v, c.dir, next - c.impulse)
      c.impulse = next
    }
    for (let pass = 0; pass < 10; pass++) {
      for (const c of rows) {
        apply(c, c.target, 0, Infinity)
        if (c.tangent)
          for (const t of c.tangent) apply(t, 0, -c.impulse * c.a.ground.grip, c.impulse * c.a.ground.grip)
      }
      for (const c of limits) {
        const i = c.i,
          excess = clamp(v[i], c.lo, c.hi) - v[i]
        if (!excess) continue
        if (!c.dir) {
          const row = vec()
          row[i] = 1
          c.dir = solve(row)
        }
        push(v, c.dir, excess / c.dir[i])
      }
      if (rows.length === 0 && pass >= 2) break
    }
    for (const c of rows)
      if (!c.b && c.impulse > 0.05 && -c.vn > this.hit) {
        this.hit = -c.vn
        this.contact = c.a.p
      }
    this.shock = max(this.shock, clamp((this.hit - 1.3) / 5))
    for (const { i, lo, hi } of limits) {
      v[i] = clamp(v[i], lo, hi)
      if (i >= 6) this.joints[i].value += v[i] * dt
    }
    for (let i = 0; i < 3; i++) v[i] = clamp(v[i], -45, 45)
    const spin = Math.hypot(v[3], v[4], v[5])
    if (spin > 6.52) for (let i = 3; i < 6; i++) v[i] *= 6.52 / spin
    this.capture()
    this.hip = shift(this.hip, v, dt)
    const w = [v[3], v[4], v[5]],
      omega = len(w)
    if (omega > 1e-7) {
      const axis = mul(w, 1 / omega)
      this.root = this.root.map((a) => turn(a, axis, omega * dt))
    }
    this.shape()
  }
}
