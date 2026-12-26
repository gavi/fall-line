// Small geometry vocabulary. World Y is up and travel starts along -Z.
export const { sin, cos, tan, sqrt, atan2, abs, exp, PI, min, max, floor, hypot, pow } = Math
export const TAU = 2 * PI,
  up = [0, 1, 0],
  right = [1, 0, 0],
  front = [0, 0, -1]
export const mix = (a, b, t) => a + (b - a) * t,
  clamp = (x, a = 0, b = 1) => min(b, max(a, x)),
  smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  shift = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]
export const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const norm = (a) => mul(a, 1 / (sqrt(dot(a, a)) || 1)),
  lerp = (a, b, t) => shift(a, sub(b, a), t)
export const forward = (t) => [sin(t), 0, -cos(t)],
  side = (t) => [cos(t), 0, sin(t)]
export function random(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
export const rgb = (c) =>
  typeof c == 'number' ? [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255] : c
export const shade = (c, v) => mul(rgb(c), v)
const zero = [0, 0, 0]
// 12 floats per vertex: position, face normal, pigment, material id and UV
export class Mesh {
  constructor(mobile = false) {
    this.mobile = mobile
    this.data = new Float32Array(12 * 1024)
    this.reset()
  }
  reset() {
    this.contact = null
    this.n = 0
    this.map = null
    this.mat = 0
  }
  write(a, n, c, u, m) {
    let i = this.n,
      d = this.data
    if (i >= d.length) {
      this.data = new Float32Array(d.length * 2)
      this.data.set(d)
      d = this.data
    }
    d[i] = a[0]
    d[i + 1] = a[1]
    d[i + 2] = a[2]
    d[i + 3] = n[0]
    d[i + 4] = n[1]
    d[i + 5] = n[2]
    d[i + 6] = c[0]
    d[i + 7] = c[1]
    d[i + 8] = c[2]
    d[i + 9] = m
    d[i + 10] = u[0]
    d[i + 11] = u[1]
    this.n += 12
  }
  tri(a, b, c, col, ua = zero, ub = zero, uc = zero, m = this.mat) {
    if (this.map) {
      a = this.map(a)
      b = this.map(b)
      c = this.map(c)
    }
    const n = norm(cross(sub(b, a), sub(c, a))),
      k = rgb(col)
    this.write(a, n, k, ua, m)
    this.write(b, n, k, ub, m)
    this.write(c, n, k, uc, m)
  }
  quad(a, b, c, d, col, ua, ub, uc, ud, m = this.mat) {
    this.tri(a, b, c, col, ua, ub, uc, m)
    this.tri(a, c, d, col, ua, uc, ud, m)
  }
  box(o, x, y, z, col) {
    // oriented half-extents
    const a = add(x, y),
      b = sub(x, y),
      p = add(o, z),
      q = sub(o, z),
      A = add(p, a),
      B = add(p, b),
      C = sub(p, a),
      D = sub(p, b),
      E = add(q, a),
      F = add(q, b),
      G = sub(q, a),
      H = sub(q, b)
    this.quad(A, B, C, D, col)
    this.quad(E, H, G, F, col)
    this.quad(A, E, F, B, col)
    this.quad(B, F, G, C, col)
    this.quad(C, G, H, D, col)
    this.quad(A, D, H, E, col)
  }
  tube(a, b, r, s, col, n = 8, axis = null, scale = 1) {
    if (this.mobile) n = max(3, Math.round(n * 0.6))
    let w = norm(sub(b, a)),
      v = norm(cross(w, axis || (abs(w[0]) > 0.95 ? up : right))),
      u = cross(v, w)
    const ring = (t) => add(mul(u, cos(t)), mul(v, sin(t) * scale))
    let p = shift(a, u, r),
      q = shift(b, u, s)
    for (let i = 1; i <= n; i++) {
      let e = ring((i * TAU) / n),
        P = shift(a, e, r),
        Q = shift(b, e, s)
      this.quad(p, P, Q, q, col)
      this.tri(a, P, p, col)
      if (s) this.tri(b, q, Q, col)
      p = P
      q = Q
    }
  }
  // horizontal cross sections, each [y, radiusX, radiusZ, centerX, centerZ, colorToNext, rotation]
  loft(rows, n = 12) {
    if (this.mobile) n = max(6, Math.round(n * 0.62))
    let old, prev
    for (let k = 0; k < rows.length; k++) {
      let [y, x, z, cx = 0, cz = 0, col = 0, ang = 0] = rows[k],
        ring = []
      for (let j = 0; j < n; j++) {
        let t = (TAU * (j + 0.5)) / n,
          X = x * cos(t),
          Z = z * sin(t)
        ring.push([cx + X * cos(ang) - Z * sin(ang), y, cz + X * sin(ang) + Z * cos(ang)])
      }
      if (old)
        for (let j = 0; j < n; j++) {
          let i = (j + 1) % n
          this.quad(old[j], ring[j], ring[i], old[i], typeof prev === 'function' ? prev(j, n) : prev)
        }
      old = ring
      prev = col
    }
  }
  oval(o, rx, ry, rz, col, n = 9, l = 6, rough = 0, rng = Math.random) {
    if (this.mobile) {
      n = max(4, Math.round(n * 0.6))
      l = max(2, Math.round(l * 0.6))
    }
    let old
    for (let i = 0; i <= l; i++) {
      let t = PI * (i / l - 0.5),
        ring = []
      for (let j = 0; j < n; j++) {
        const f = (TAU * (j + (i % 2) * 0.36)) / n,
          k = cos(t) * (1 + rough * (rng() - 0.5))
        ring.push([
          o[0] + rx * k * cos(f),
          o[1] + ry * (sin(t) + rough * k * (rng() - 0.5) * 0.4),
          o[2] + rz * k * sin(f),
        ])
      }
      if (old)
        for (let j = 0; j < n; j++) {
          let k = (j + 1) % n
          this.tri(old[j], ring[j], ring[k], col)
          this.tri(old[j], ring[k], old[k], col)
        }
      old = ring
    }
  }
  array() {
    return this.data.subarray(0, this.n)
  }
}
