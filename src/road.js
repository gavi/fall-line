import {
  mix,
  clamp,
  smooth,
  cos,
  sin,
  add,
  shift,
  lerp,
  norm,
  cross,
  forward,
  side,
  up,
  floor,
  PI,
} from './mesh.js'
export const length = 2400,
  width = 4.25
// Heading keyframes in degrees. Smooth curvature reversals let the rider
// set up a carve before the apex. Station is measured in horizontal metres.
const keys = [
  [-100, -4],
  [-44, 16],
  [-9, 10],
  [43, -26],
  [103, 13],
  [195, -43],
  [283, 24],
  [378, -30],
  [418, 32],
  [509, -45],
  [591, 19],
  [683, -21],
  [726, 40],
  [809, -51],
  [902, 10],
  [1015, -57],
  [1087, 33],
  [1162, -32],
  [1251, 19],
  [1351, -38],
  [1441, 34],
  [1501, -19],
  [1582, 19],
  [1626, -53],
  [1717, 40],
  [1822, -31],
  [1904, 24],
  [1956, -40],
  [2045, 33],
  [2141, -41],
  [2210, 31],
  [2298, -33],
  [2390, 18],
  [2500, -24],
  [2820, 10],
]
function angle(s) {
  let i = 0
  while (i < keys.length - 2 && s >= keys[i + 1][0]) i++
  let [a, b] = keys[i],
    [c, d] = keys[i + 1]
  return (mix(b, d, smooth((s - a) / (c - a))) * PI) / 180
}
function slope(s) {
  return 0.111 + 0.027 * cos(s * 0.018) + 0.02 * sin(s * 0.046) + 0.012 * cos(s * 0.093)
}
let step = 0.5,
  pts = [],
  p = [0, 0, 0],
  start = -100
for (let s = start; s <= 2820; s += step) {
  const t = angle(s),
    grade = slope(s),
    k = angle(s + 0.5) - angle(s - 0.5),
    bank = -clamp(k * 2.5, -0.065, 0.065)
  pts.push({ p, t, k, grade, bank })
  p = shift(p, add(forward(angle(s + 0.25)), [0, -slope(s + 0.25), 0]), step)
}
const dy = 32 - pts[(length - start) * 2].p[1]
for (let a of pts) a.p[1] += dy
export function road(s) {
  let i = clamp((s - start) / step, 0, pts.length - 1.01),
    a = pts[floor(i)],
    b = pts[floor(i) + 1],
    f = i - floor(i)
  let t = mix(a.t, b.t, f),
    grade = mix(a.grade, b.grade, f),
    bank = mix(a.bank, b.bank, f)
  let P = lerp(a.p, b.p, f),
    F = norm(shift(forward(t), up, -grade)),
    R = shift(side(t), up, bank),
    U = norm(cross(R, F))
  return {
    p: P,
    t,
    k: mix(a.k, b.k, f),
    bank,
    grade,
    F,
    R,
    U,
    at: (x, y = 0) => shift(shift(P, R, x), up, y),
  }
}
export const gates = keys.slice(2, -2).map(([s, t], i) => ({
  s: s + 6,
  apex: (s + keys[i + 3][0]) * 0.5,
  d: Math.sign(keys[i + 3][1] - t),
  k: Math.abs(road((s + keys[i + 3][0]) * 0.5).k),
}))
