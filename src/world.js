import {
  Mesh,
  clamp,
  smooth,
  sin,
  cos,
  min,
  max,
  add,
  sub,
  mul,
  shift,
  lerp,
  norm,
  cross,
  up,
  right,
  side,
  forward,
  random,
  floor,
} from './mesh.js'
import { ground, railAt } from './terrain.js'
import { road, width, length, gates } from './road.js'
const pick = (list, r) => list[floor(list.length * r())]
const stone = [0x967161, 0xd99d6e, 0xb57e56, 0xbc8157, 0x935c47, 0xdeaa79, 0xb57455]
const grass = [0xd7993d, 0xd4a445, 0xeba74b, 0xeeb64d, 0xd8943b, 0xedb754, 0xe0ac4a]
// Angled, intersecting leaf sprays surround a branching three-dimensional trunk.
function fan(m, base, w, h, r, id, count, shade = 1) {
  let a = r() * 3.14
  for (let i = 0; i < count; i++) {
    a += 3.14 / count
    let x = mul(side(a), w * (0.42 + 0.17 * r())),
      y = shift(shift(base, up, h * (0.85 + r() * 0.37)), forward(a), h * (r() - 0.5) * 0.72)
    let v = shade * (0.85 + r() * 0.28)
    m.quad(sub(base, x), add(base, x), add(y, x), sub(y, x), [v, v, v], [0, 1], [1, 1], [1, 0], [0, 0], id)
  }
}
function bush(m, p, h, r) {
  fan(m, shift(p, up, -0.18 * h), h * 3.6, h * 1.72, r, 9, 3, 0.78 + r() * 0.44)
}
function tree(m, p, h, r, type) {
  const k = h / 8,
    at = (x, y, z) => add(p, mul([x, y, z], k))
  const bark = pick([0x735d48, 0x8a6c4b, 0x68543b], r)
  const aspect = type ? 0.77 : 1.13
  const lean = (r() - 0.55) * 2 + 0.18
  // Kinks and taper carry through the forks. The ends disappear inside
  // intersecting sprays instead of stopping at the edge of a crown.
  m.mat = 10
  const limb = (a, b, start, end, count) => {
    let prev = a,
      rad = start
    for (let i = 1; i <= count; i++) {
      const t = i / count
      let q =
        i === count
          ? b
          : add(lerp(a, b, t), mul([r() - 0.5, r() - 0.5, r() - 0.5], k * (start * 1.5 + 0.14)))
      const next = (1 - t) * start + t * end
      m.tube(shift(prev, norm(sub(prev, q)), rad * 0.38 * k), q, rad * k, next * k, bark, 5)
      rad = next
      prev = q
    }
  }
  let root = at(0, -2, 0),
    fork = at(lean * 0.37, 1.52, 0.21),
    peak = at(lean * 0.96, 3.7, -0.21)
  limb(root, fork, 0.39, 0.235, 4)
  limb(fork, peak, 0.247, 0.107, 4)
  let rot = r() * 6.28
  for (let j = 0; j < 7; j++) {
    let t = rot + j * 2.4 + 0.43 * r(),
      radius = aspect * (1.73 + 1.48 * r()) * (1.25 - 0.105 * j)
    let x = cos(t) * radius + lean,
      z = sin(t) * radius,
      y = 2.95 + j * 0.44 + 1.37 * r()
    let a = lerp(fork, peak, 0.125 * j),
      b = at(x * 0.62, y - 0.64 - r() * 0.71, z * 0.63)
    limb(a, b, 0.142 - 0.01 * j, 0.073, 3)
    for (let i = 0; i < 3; i++) {
      const phi = t + i * 2.21,
        off = 0.67 + r() * 0.68
      let end = at(x + off * cos(phi), y + 1.35 * r(), z + off * sin(phi))
      let elbow = shift(lerp(b, end, 0.52), side(phi), 0.27 * k)
      limb(b, elbow, 0.067, 0.041, 2)
      limb(elbow, end, 0.045, 0.013, 2)
      let size = 0.69 + r() * 0.59
      fan(
        m,
        shift(end, up, -1.02 * size * k),
        k * size * (2.45 + r() * 0.9),
        k * size * (2.43 + r() * 0.93),
        r,
        7,
        2,
        0.77 + 0.3 * r(),
      )
      if (i !== 1) fan(m, shift(elbow, up, -0.34 * k), k * 1.87, k * 1.54, r, 7, 1, 0.97)
    }
  }
  m.mat = 0
}
function power(m, s) {
  let r = road(s),
    o = r.at(-5.52),
    P = (x, y) => shift(shift(o, up, y), r.R, x),
    n = road(s + 47)
  m.tube(P(0, -1), P(0, 8.3), 0.15, 0.092, 0x654638, 7)
  m.box(P(0, 7.63), mul(r.R, 1.48), mul(up, 0.077), mul(r.F, 0.066), 0x664b39)
  for (let x of [-1.27, 0, 1.27]) {
    let y = x ? 7.88 : 8.52
    m.tube(P(x, y - 0.27), P(x, y), 0.055, 0.06, 0x354445, 6)
    let a = P(x, y),
      b = shift(n.at(-5.52, y), n.R, x),
      prev = a
    for (let i = 1; i <= 12; i++) {
      let t = i / 12,
        c = shift(lerp(a, b, t), up, -3.8 * t * (1 - t))
      m.tube(prev, c, 0.015, 0.015, 0x363138, 3)
      prev = c
    }
  }
}
function warning(m, s, dir, small = false) {
  let r = road(s),
    o = r.at(-dir * 4.97, small ? 1.39 : 2.13),
    u = up,
    x = side(r.t - 0.17 * dir),
    z = norm(cross(x, u)),
    P = (a, b, c = 0) => shift(shift(shift(o, x, a), u, b), z, c)
  m.tube(P(0, -2.8, -0.09), P(0, 0, -0.09), 0.053, 0.053, 0x959588, 6)
  let h = small ? 0.44 : 0.59
  if (!small) {
    let face = (size, c, col) => m.quad(P(0, size, c), P(-size, 0, c), P(0, -size, c), P(size, 0, c), col)
    face(0.79, 0, 0xffb317)
    face(0.756, 0.009, 0x292525)
    face(0.713, 0.015, 0xffbd0d)
    let v = (a, b) => P(a * dir, b, 0.024)
    m.quad(v(-0.178, -0.39), v(-0.038, -0.39), v(-0.038, -0.08), v(-0.178, -0.08), 0x16191e)
    m.quad(v(-0.178, -0.08), v(-0.038, -0.08), v(0.125, 0.087), v(0.017, 0.19), 0x16191e)
    m.tri(v(-0.08, 0.29), v(0.277, 0.34), v(0.215, -0.01), 0x16191e)
  } else {
    m.box(o, mul(x, 0.33), mul(u, h), mul(z, 0.027), 0xffb914)
    let v = (a, b) => P(a * dir, b, 0.036)
    for (let k of [-1, 1])
      m.quad(v(-0.275, 0.423 * k), v(-0.027, 0.423 * k), v(0.3, 0), v(0.04, 0), 0x202329)
  }
}
export const chunkSize = 48
export function section(index) {
  let m = new Mesh(),
    r = random(7483 + index * 281),
    start = index * chunkSize,
    end = start + chunkSize
  for (let s = start; s < end; s++) {
    let a = road(s),
      b = road(s + 1),
      w = width
    m.quad(a.at(-w), a.at(w), b.at(w), b.at(-w), 0x676572, [-w, s], [w, s], [w, s + 1], [-w, s + 1], 1)
    // Share normals along the centerline to avoid seams in grazing highlights.
    for (let i = m.n - 72; i < m.n; i += 12) m.data.set(m.data[i + 11] === s ? a.U : b.U, i + 3)
    m.mat = 5
    for (let d of [-1, 1]) {
      let k = d * w,
        j = k + d * 0.22,
        z = k + d * 1.46
      m.quad(a.at(k), a.at(j, -0.03), b.at(j, -0.03), b.at(k), 0xac8b72)
      m.quad(a.at(j, -0.03), a.at(z, -0.07), b.at(z, -0.07), b.at(j, -0.03), pick(grass, r))
    }
    m.mat = 0
    // Weathered zinc W-beam with red reflectors on a timber post.
    if (railAt(s)) {
      const beam = [
        [4.91, 0.49],
        [4.83, 0.56],
        [4.89, 0.65],
        [4.83, 0.74],
        [4.93, 0.82],
        [5.01, 0.82],
      ]
      for (let j = 1; j < beam.length; j++) {
        let p = beam[j - 1],
          q = beam[j]
        m.quad(
          a.at(...p),
          b.at(...p),
          b.at(...q),
          a.at(...q),
          [0, 0x7b7970, 0xb6b1a4, 0xd7c7b3, 0xcdc5b2, 0xf5e0b9][j],
        )
      }
      if (s % 3 === 0) {
        m.box(a.at(5.02, 0.34), mul(a.R, 0.082), mul(up, 0.49), mul(a.F, 0.094), 0x785744)
        if (s % 9 === 0) {
          m.box(a.at(4.94, 0.873), mul(a.R, 0.073), mul(up, 0.088), mul(a.F, 0.045), 0xe9dfc8)
          m.box(
            shift(a.at(4.938, 0.88), a.F, -0.05),
            mul(a.R, 0.063),
            mul(up, 0.052),
            mul(a.F, 0.012),
            0xf04a21,
          )
        }
      }
    }
    if (s % 24 === 0 && s > 5) {
      m.box(a.at(-4.73, 0.43), mul(a.R, 0.063), mul(up, 0.6), mul(a.F, 0.052), 0xfff4cd)
      m.box(a.at(-4.73, 0.828), mul(a.R, 0.067), mul(up, 0.105), mul(a.F, 0.056), 0x302e38)
      m.box(a.at(-4.73, 0.86), mul(a.R, 0.07), mul(up, 0.04), mul(a.F, 0.061), 0xffac19)
    }
    for (let d of [-1, 1]) {
      for (let j = 0; j < 12; j++) {
        let b = road(s + r()),
          x = 4.25 + r() * 2.2,
          o = b.at(x * d, -0.086 + (x > 5.7 ? (x - 5.7) * (d === 1 ? -0.29 : 0.32) : 0))
        let h = (0.18 + 0.64 * r()) * clamp((x - 4.22) * 1.8, 0.19, 1.32)
        fan(m, o, 0.32 + h * 1.47, h, r, 8, 2, 0.81 + r() * 0.45)
      }
      m.mat = 4
      if (r() < 0.53)
        m.oval(
          a.at((4.45 + r() * 0.6) * d, -0.05),
          r() * 0.17,
          0.04 + r() * 0.12,
          r() * 0.17,
          pick(stone, r),
          5,
          3,
          0.5,
          r,
        )
      m.mat = 0
      if (r() < 0.144) bush(m, a.at(d * (5.53 + r() * 0.76), 0.02), 0.24 + r() * 0.58, r)
    }
    if (s % 47 === -26 || s % 47 === 21) power(m, s)
    if (s === 3 || s === 31 || s === 37 || s === 77 || s === 89 || (s > 150 && s % 103 === 18)) {
      const oak = random(179 + s * 11)
      tree(m, a.at(6.5, -0.59), s === 3 ? 7.9 : 7.6 + oak() * 4, oak, 0)
    }
    // The shaded groves give way to an exposed approach to the finish.
    if (((s > 480 && s < 690) || (s > 1250 && s < 1410) || (s > 1990 && s < 2110)) && s % 8 === 2)
      tree(m, a.at(6.19 + r() * 0.9, -0.72), 7 + r() * 4, r, 1)
    if (s > 2170 && s % 7 === 0) tree(m, a.at(-6.8, 0.6), 5 + r() * 4, r, 0)
    if (s % 6 === 0) {
      let h = 4 + 3.1 * sin(s * 0.037 + 0.6) + 1.32 * sin(s * 0.138)
      m.mat = 4
      if (r() > 0.2 || s < 60)
        m.oval(
          a.at(-9.5 - r() * 2, 1.2),
          3.35 + r() * 1.44,
          max(1.8, h),
          3.1 + r() * 3.1,
          pick(stone, r),
          12,
          7,
          0.32,
          r,
        )
      m.mat = 0
      if (r() > 0.5 && s > 10) tree(m, a.at(-7.1 - r() * 3, 1.28), 5 + r() * 6, r, r() < 0.44 ? 1 : 0)
      if (s === 54 || s === 132 || (s > 120 && r() < 0.15))
        tree(m, a.at(6.23 + r() * 0.72, -0.63), 5.4 + r() * 5.7, r, r() < 0.6 ? 0 : 1)
    }
  }
  // Continuous hills and coastal escarpment at a coarser sampling interval.
  for (let s = start; s < end; s += 3)
    for (let d of [-1, 1]) {
      let a = ground(s, d),
        b = ground(s + 3, d)
      // Average both derivatives of the height field for continuous lighting.
      let before = ground(s - 3, d),
        after = ground(s + 6, d)
      const normals = (strip, prev, next) =>
        strip.map((p, j) => {
          const along = sub(next[j], prev[j])
          const across = sub(strip[min(j + 1, strip.length - 1)], strip[max(0, j - 1)])
          return mul(norm(cross(across, along)), d)
        })
      let A = normals(a, before, b),
        B = normals(b, a, after)
      for (let j = 1; j < a.length; j++) {
        m.mat = d < 0 || j === 1 || j === 5 || j === 6 ? 5 : 4
        let colors =
          d < 0 ? (j < 4 ? grass : [0xb9913e, 0xaf8c3c, 0xc19742, 0x93903c]) : j < 3 ? grass : stone
        m.tri(a[j - 1], a[j], b[j], pick(colors, r))
        m.tri(a[j - 1], b[j], b[j - 1], pick(colors, r))
        const n = [A[j - 1], A[j], B[j], A[j - 1], B[j], B[j - 1]]
        for (let u = 0; u < 6; u++) m.data.set(n[u], m.n - 69 + 12 * u)
      }
      m.mat = 0
      for (let v = 0; v < 5; v++) {
        let u = r()
        for (let j = 1; j < (d > 0 ? 7 : 4); j++) {
          if (d > 0 && (j === 2 || j === 3 || j === 4)) continue
          let o = lerp(lerp(a[j - 1], b[j - 1], u), lerp(a[j], b[j], u), r())
          if (r() > 0.29)
            fan(m, shift(o, up, -0.17), 1.1 + r(), 0.53 + r() * 0.55, r, 8, 1, 0.91 + r() * 0.29)
          if (r() < 0.12) bush(m, o, 0.48 + r() * 0.89, r)
        }
      }
      if (d < 0 && s % 12 === 0 && r() > 0.33) tree(m, a[3], 4.4 + r() * 6, r, 0)
    }
  for (let g of gates) {
    let s = g.s - 14
    if (s >= start && s < end && s > 0) warning(m, s, g.d)
    if (g.k > 0.021)
      for (let i = 0; i < (g.s < 0 ? 1 : 3); i++) {
        s = g.s + (g.s < 0 ? 9 : 10) + 6 * i
        if (s >= start && s < end) warning(m, s, g.d, true)
      }
  }
  if (start <= length && end > length) {
    const a = road(length)
    for (let d of [-1, 1]) {
      m.tube(a.at(d * 4.42, -0.2), a.at(d * 4.42, 5.62), 0.13, 0.13, 0x292935)
      m.box(a.at(d * 4.42, 2), mul(a.R, 0.21), mul(up, 2), mul(a.F, 0.21), 0xffb71a)
    }
    for (let i = -11; i < 11; i++)
      for (let j = 0; j < 3; j++) {
        let c = (i + j) % 2 ? 0x23212c : 0xfff5d8
        m.box(a.at((i + 0.5) * 0.4, 4.58 + 0.4 * j), mul(a.R, 0.201), mul(up, 0.201), mul(a.F, 0.039), c)
      }
  }
  return m
}
export function hills() {
  const m = new Mesh(),
    r = random(18643)
  m.mat = 6
  // Layered receding headlands, islands and sea stacks.
  for (let i = 0; i < 7; i++) {
    let o = road(220 + 395 * i).p
    o = shift(o, right, 480 + r() * 259)
    o[1] = -14
    let h = 32 + r() * 47
    m.oval(o, 73 + r() * 45, h, 115 + r() * 83, pick([0x67674d, 0x776551, 0x826a50], r), 21, 10, 0.31, r)
    for (let j = 0; j < 15; j++) {
      let p = add(o, [110 + r() * 201, 0, 410 * r() - 213])
      let w = r() ** 3 * 32 + 4
      m.oval(p, w, w * (0.84 + r()), w * 1.1, pick(stone, r), 7, 4, 0.46, r)
    }
  }
  // Lighthouse on the headland above the last few bends.
  const coast = road(2200).p
  let base = add(coast, [124, 0, -40])
  base[1] = 0
  m.oval(base, 56, 34, 90, 0x856c55, 17, 7, 0.16, r)
  m.oval(shift(base, up, 23), 24, 12, 39, 0x9b9842, 13, 5, 0.12, r)
  m.mat = 0
  const loc = (y) => shift(base, up, y)
  for (let j = 0; j < 5; j++)
    m.tube(loc(32 + j * 6), loc(38 + j * 6), 5 - 0.38 * j, 4.62 - 0.38 * j, j % 2 ? 0xe23722 : 0xfff9e3, 14)
  m.tube(loc(62), loc(63), 4.8, 4.8, 0x283341, 16)
  m.tube(loc(63), loc(68), 3, 3, 0xffdb69, 12)
  for (let j = 0; j < 8; j++)
    m.tube(
      shift(loc(63), side(0.7854 * j), 3),
      shift(loc(68), side(0.7854 * j), 3),
      0.22,
      0.22,
      0x303646,
      5,
    )
  m.tube(loc(68), loc(72), 4.3, 0.33, 0xc92e1b, 14)
  for (let j = 0; j < 3; j++) {
    let last
    for (let i = -60; i <= 60; i++) {
      let t = i * 0.05236,
        h = 105 + 67 * sin(t * 8 + j * 5) + 43 * cos(t * 17) + 41 * sin(t * 23) + r() * 64
      let p = shift([0, 0, -1290], forward(t), 1980 + j * 380)
      h = (h + 107 * j) * smooth((-i - 1 + j * 2) / 7)
      let a = shift(p, up, h - 3),
        b = shift(p, up, -30)
      if (last && (i < 5 || i > 54)) m.quad(last[0], last[1], b, a, 0x646089)
      last = [a, b]
    }
  }
  return m
}
