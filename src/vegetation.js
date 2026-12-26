// Local, seeded coastal plant communities. All distances are in metres.
import {
  TAU,
  up,
  right,
  sub,
  shift,
  add,
  mul,
  lerp,
  norm,
  cross,
  rgb,
  sin,
  cos,
  side,
  forward,
  random,
} from './mesh.js'

// Sweep a tapered section along a curved branch. Adjacent spans share their
// rings, bark coordinates and smooth normals, including around tight bends.
function branch(m, knots, radii, sides, color) {
  // On phones the natural fork points already make a curved silhouette.
  // Omit the intermediate rings and the finest twigs inside the canopy.
  if (m.mobile && sides === 4) return
  if (m.mobile) sides = sides === 10 ? 6 : 4
  const last = knots.length - 1
  let old,
    axis,
    previous,
    length = 0
  for (let j = 0; j <= 2 * last; j += m.mobile ? 2 : 1) {
    const i = Math.min(last - 1, j >> 1),
      t = j / 2 - i
    const a = knots[Math.max(0, i - 1)],
      b = knots[i],
      c = knots[i + 1],
      d = knots[Math.min(last, i + 2)]
    const p = t === 0 ? b : t === 1 ? c : shift(lerp(b, c, 0.5), sub(add(b, c), add(a, d)), 0.0625)
    const tangent = norm(t === 0 ? sub(c, a) : t === 1 ? sub(d, b) : sub(c, b))
    if (!axis) axis = Math.abs(tangent[0]) > 0.9 ? up : right
    const v = norm(cross(tangent, axis))
    axis = cross(v, tangent)
    const radius = radii[i] + t * (radii[i + 1] - radii[i])
    if (j) length += Math.hypot(...sub(p, previous))
    const ring = []
    for (let k = 0; k <= sides; k++) {
      const phi = ((k % sides) * TAU) / sides
      let n = shift(mul(axis, cos(phi)), v, sin(phi))
      const flute = 1 + 0.057 * sin(3 * phi + length * 0.85) + 0.033 * cos(5 * phi - length * 1.6)
      const q = shift(p, n, radius * flute)
      const entry = [q, n, color, [k / sides, length], 10]
      ring.push(entry)
      if (!old || !k) continue
      m.write(...old[k - 1])
      m.write(...old[k])
      m.write(...entry)
      m.write(...old[k - 1])
      m.write(...entry)
      m.write(...ring[k - 1])
    }
    previous = p
    old = ring
  }
}

// Four gently bowed triangles per spray. The normals describe a leafy volume
// around the branch tip, independent of the orientation of the triangles.
function spray(m, origin, x, y, bend, pigment, id) {
  const rim = []
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const offset = shift(mul(x, u), y, v)
    const n = norm(shift(offset, up, 0.5))
    rim.push([add(origin, offset), n, pigment, [0.5 + u * 0.5, 0.5 - v * 0.5], id])
  }
  for (let k = 0; k < 4; k++) {
    m.write(...rim[k])
    m.write(...rim[(k + 1) % 4])
    m.write(add(origin, bend), up, pigment, [0.5, 0.5], id)
  }
}

function tuft(m, center, width, height, r, color, id) {
  const a = r() * TAU
  for (let i = 0; i < 3; i++) {
    const angle = a + i * 1.95 + r() * 0.43
    const leg = forward(angle)
    const x = shift(mul(side(angle), width * (0.85 + 0.2 * r())), up, (r() - 0.5) * height * 0.61)
    const y =
      i === 2
        ? shift(mul(leg, width * 0.82), up, height * 0.23)
        : shift(mul(up, height * (0.82 + 0.32 * r())), leg, (r() - 0.5) * width)
    const bulge = i === 2 ? mul(up, height * 0.42) : mul(leg, width * 0.21)
    const pigment = mul(color, 0.88 + 0.23 * r())
    if (!m.mobile || i !== 1) spray(m, center, x, y, bulge, pigment, id)
  }
}

export function tree(m, p, h, r, upright) {
  const scale = h / 8
  const at = (x, y, z) => shift(p, [x, y, z], scale)
  const bark = rgb([0x786451, 0x736653, 0x6f5b49][Math.floor(3 * r())])
  const color = mul(upright ? [0.81, 0.96, 1.12] : [1.02, 1, 0.85], 0.87 + r() * 0.26)
  const drift = (r() - 0.6) * 1.8
  const sweep = (r() - 0.5) * 1.6
  const trunk = [-1.7, 0, 0.8, 1.7, 2.22, 2.75, 3.24, 3.8, 4.31, 4.85, 5.45].map((y, i) => {
    const t = Math.max(0, y) / 5.45
    return at(
      drift * t + 0.28 * sin(t * 6.8) + (r() - 0.5) * 0.19,
      y,
      t * sweep + 0.19 * sin(i * 1.17) + (r() - 0.5) * 0.14,
    )
  })
  const limb = (path, widths, n) =>
    branch(
      m,
      path,
      widths.map((v) => v * scale),
      n,
      bark,
    )
  limb(trunk, [0.52, 0.44, 0.325, 0.293, 0.247, 0.218, 0.181, 0.149, 0.103, 0.066, 0.015], 10)
  const rot = r() * TAU
  const sprigs = random(Math.floor(1019 * h + 11 * p[1]))
  for (let j = 0; j < 7; j++) {
    const a = rot + j * 2.4 + r() * 0.52
    const axis = side(a),
      crosswind = forward(a)
    const radius = (upright ? 0.74 : 1.08) * (2.35 + r() * 1.32) * (1.19 - j * 0.107)
    const limbHeight = 3.55 + j * (upright ? 0.53 : 0.39) + r() * 0.91
    const base = trunk[3 + j]
    const tip = shift(at(drift, limbHeight, sweep), axis, radius)
    const mid = shift(
      shift(lerp(base, tip, 0.55), up, -scale * (0.13 + r() * 0.31)),
      crosswind,
      (r() - 0.5) * scale,
    )
    const knot = shift(lerp(mid, tip, 0.58), crosswind, (r() - 0.5) * scale * 0.68)
    const start = shift(lerp(base, mid, 0.38), up, scale * (r() + 0.09) * 0.38)
    limb([base, start, mid, knot, tip], [0.196 - j * 0.017, 0.114 - j * 0.009, 0.071, 0.045, 0.013], 6)
    const canopy = mul(color, 0.87 + j * 0.036)
    const crown = (end, size) =>
      tuft(m, end, size * (upright ? 1.18 : 1.56), size * (upright ? 1.38 : 0.98), r, canopy, 7)
    if (j < 4) {
      // Short irregular side shoots break up bare stretches below the crown.
      const sign = sprigs() < 0.5 ? -1 : 1
      const a = shift(shift(start, crosswind, sign * scale * 0.53), up, scale * 0.43)
      const b = shift(shift(a, axis, (sprigs() - 0.34) * scale), up, scale * (0.3 + sprigs() * 0.59))
      limb([start, a, b], [0.06, 0.035, 0.008], 4)
      tuft(m, b, scale * (0.81 + 0.38 * sprigs()), scale * 0.72, sprigs, mul(color, 0.86), 7)
    }
    crown(tip, scale * (1.08 + 0.36 * r()))
    for (let k = 0; k < 3; k++) {
      const from = k === 1 ? knot : mid
      const end = shift(
        shift(
          shift(tip, crosswind, (k - 1) * scale * (0.76 + r() * 0.75)),
          axis,
          (r() - 0.67) * scale * 1.35,
        ),
        up,
        (r() - 0.46 + (k === 1 ? 0.7 : 0)) * scale,
      )
      const arch = shift(shift(lerp(from, end, 0.53), axis, (r() - 0.58) * scale * 0.88), up, -0.18 * scale)
      limb([from, arch, end], [0.047, 0.028, 0.006], 4)
      crown(end, scale * (0.63 + 0.6 * r()))
    }
  }
  tuft(m, trunk.at(-1), 1.72 * scale, 1.69 * scale, r, color, 7)
}

export function bush(m, p, h, r) {
  const c = mul(r() < 0.42 ? [0.93, 1, 1.2] : [1.02, 0.92, 0.79], 0.78 + r() * 0.39)
  const a = r() * TAU
  for (let i = 0; i < 3; i++) {
    const scale = h * (i === 0 ? 1 : 0.52 + 0.27 * r())
    const origin = shift(shift(p, side(a), i === 0 ? 0 : (i === 1 ? 1 : -1) * h * 0.73), up, scale * 0.49)
    tuft(m, origin, scale * 1.1, scale * 0.83, r, c, 9)
  }
}

export function grasses(m, p, width, h, r, shade, count = 2, flowers = false) {
  if (m.mobile) count = 1
  const base = r() * TAU
  const c = mul([1, 0.95 + r() * 0.12, 0.82 + r() * 0.27], shade)
  for (let i = 0; i < count; i++) {
    const a = base + i * 1.66
    const x = mul(side(a), width * (0.42 + 0.15 * r()))
    const tip = shift(shift(p, up, h * (0.87 + r() * 0.24)), forward(a), h * (r() - 0.5) * 0.67)
    m.quad(
      sub(p, x),
      add(p, x),
      add(tip, x),
      sub(tip, x),
      c,
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
      flowers ? 8.5 : 8,
    )
  }
}
