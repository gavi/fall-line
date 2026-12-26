// Both the collision mesh and the visible hillside share these cross sections.
// The shelf gives way to a broken rock face, then a steep debris slope.
import { side, sin, clamp, right, shift, lerp, min, max, floor, sub, norm, cross } from './mesh.js'
import { road, width } from './road.js'
export const railAt = (s) => floor(s) > 40 && sin(floor(s) * 0.034) < -0.45
const bank = [
  [2, 0.68],
  [6, 3.6],
  [13, 8],
  [24, 13],
  [50, 23],
  [110, 48],
  [330, 82],
]
const cliff = [
  [1, -0.48],
  [3.4, -4.95],
  [7.4, -13.2],
  [10, -15],
  [16, -18.6],
  [23, -26],
  [34, -43],
  [44, -63],
  [52, -66],
  [62, -82],
  [70, -110],
  [84, -143],
  [93, -147],
  [107, -175],
  [122, -225],
  [124, -252],
  [138, -262],
  [155, -311],
  [180, -389],
]
export function ground(s, d) {
  const b = road(s),
    X = side(b.t),
    start = b.at(5.71 * d, -0.07),
    points = [start]
  const incline =
    d < 0
      ? 1 + 0.24 * sin(s * 0.053) + 0.29 * sin(s * 0.012 + 0.9)
      : 1 + 0.12 * sin(0.042 * s) + 0.09 * sin(0.009 * s)
  for (const [j, k] of d < 0 ? bank : cliff) {
    let p = shift(start, lerp(X, right, clamp(j / (d > 0 ? 17 : 34))), j * d)
    p[1] +=
      k * (d < 0 ? incline : 1 + (incline - 1) * min(1, 38 / j)) +
      min(3, j * 0.16) * sin(s * 0.37 + j * 7.3) * 0.39
    points.push(p)
  }
  return points
}

// XZ bins limit the contact solver to the handful of triangles below each joint.
export class Terrain {
  constructor(station) {
    const bins = (this.bins = new Map())
    function triangle(a, b, c) {
      const u = sub(b, a),
        v = sub(c, a)
      let n = norm(cross(v, u))
      if (Math.abs(n[1]) < 0.001) return
      if (n[1] < 0) n = n.map((k) => -k)
      const f = { a, u, v, n, inv: 1 / (u[0] * v[2] - v[0] * u[2]) }
      for (let x = floor(min(a[0], b[0], c[0]) / 4); x <= floor(max(a[0], b[0], c[0]) / 4); x++)
        for (let z = floor(min(a[2], b[2], c[2]) / 4); z <= floor(max(a[2], b[2], c[2]) / 4); z++) {
          let key = x * 4096 + z
          if (!bins.has(key)) bins.set(key, [])
          bins.get(key).push(f)
        }
    }
    const quad = (a, b, c, d) => {
      triangle(a, b, c)
      triangle(a, c, d)
    }
    const origin = 3 * floor(station / 3)
    for (let s = origin - 57; s < origin + 225; s++) {
      let a = road(s),
        b = road(s + 1)
      quad(a.at(-width), a.at(width), b.at(width), b.at(-width))
      for (const d of [-1, 1]) {
        const w = d * width,
          j = w + d * 0.22,
          k = 5.71 * d
        quad(a.at(w), a.at(j, -0.03), b.at(j, -0.03), b.at(w))
        quad(a.at(j, -0.03), a.at(k, -0.07), b.at(k, -0.07), b.at(j, -0.03))
        if (s % 3 === 0) {
          let A = ground(s, d),
            B = ground(s + 3, d)
          for (let i = 1; i < A.length; i++) quad(A[i - 1], A[i], B[i], B[i - 1])
        }
      }
    }
  }
  sample(p) {
    let h = 0,
      normal = [0, 1, 0]
    const bucket = this.bins.get(floor(p[0] / 4) * 4096 + floor(p[2] / 4))
    if (bucket)
      for (let f of bucket) {
        const x = p[0] - f.a[0],
          z = p[2] - f.a[2]
        const l = (x * f.v[2] - z * f.v[0]) * f.inv,
          r = (z * f.u[0] - x * f.u[2]) * f.inv
        if (l < -0.00001 || r < -0.00001 || l + r > 1.00001) continue
        let y = f.a[1] + l * f.u[1] + r * f.v[1]
        if (y > h) {
          h = y
          normal = f.n
        }
      }
    return { h, normal }
  }
}
