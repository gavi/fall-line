import { Mesh, add, shift, mul, up, side, norm, sin, cos, clamp } from './mesh.js'
import { road } from './road.js'

// Every car is evaluated from run time, even when out of sight. Offsetting
// their stations keeps overtakes and sudden in-view spawns out of the trial.
export const carSpeed = 12,
  lane = -2.16
export function upcoming(s, t) {
  const cursor = s + t * carSpeed
  let id = Math.ceil((cursor - 216 - 14) / 503)
  return { s: 216 + 503 * id - t * carSpeed, id }
}
export function collision(state) {
  const car = upcoming(state.s, state.time)
  if (Math.abs(state.s - car.s) > 2.62) return false
  return Math.abs(state.x - lane) < 1.17 + 0.18 * Math.abs(sin(state.slip))
}
// Emergency stop after impact, with the same longitudinal motion used by
// the rider collision response.
export function stopping(t) {
  const u = clamp(t, 0, 1.2)
  return carSpeed * u - 5 * u * u
}
export function vehicle(s, id, m = new Mesh()) {
  m.reset()
  const r = road(s),
    base = r.at(lane, 0.012)
  const x = norm(r.R),
    y = r.U,
    z = mul(r.F, -1)
  m.map = ([i, j, k]) => shift(shift(shift(base, x, i), y, j), z, k)
  const paint = [0xd6d5cb, 0x314954, 0x9b422e, 0x476052, 0xb0a18a][id % 5]
  const black = 0x16191a,
    rubber = 0x161416,
    chrome = 0xb6babc,
    glass = 0x2b414c
  const box = (a, b, c, i, j, k, col) => m.box([a, b, c], [i, 0, 0], [0, j, 0], [0, 0, k], col)
  const body = (y, w, front, back, bevel) => [
    [-w + bevel, y, front],
    [w - bevel, y, front],
    [w, y, front - bevel],
    [w, y, back + bevel],
    [w - bevel, y, back],
    [-w + bevel, y, back],
    [-w, y, back + bevel],
    [-w, y, front - bevel],
  ]
  function belt(a, b, col) {
    for (let j = 0; j < 8; j++) {
      let k = (j + 1) % 8
      m.quad(a[j], b[j], b[k], a[k], col)
    }
  }
  const wagon = id % 2 === 0
  const skirt = body(0.25, 0.866, 2.16, -2.23, 0.14),
    bumper = body(0.42, 0.913, 2.23, -2.29, 0.124)
  const sill = body(0.73, 0.905, 2.175, -2.28, 0.121),
    hood = body(0.89, 0.852, 2.08, -2.18, 0.142)
  const cabin = body(0.92, 0.843, 1.02, wagon ? -2.14 : -1.64, 0.135),
    roof = body(1.46, 0.693, 0.29, wagon ? -1.93 : -1.03, 0.091)
  const cap = body(1.535, 0.66, 0.24, wagon ? -1.89 : -0.98, 0.115)
  m.mat = 14
  belt(skirt, bumper, black)
  belt(bumper, sill, paint)
  belt(sill, hood, paint)
  belt(hood, cabin, paint)
  m.mat = 15
  belt(cabin, roof, glass)
  m.mat = 14
  belt(roof, cap, paint)
  box(0, 1.506, wagon ? -0.82 : -0.37, 0.63, 0.032, wagon ? 1.025 : 0.567, paint)
  for (let i = 0; i < 8; i++) m.tube(cabin[i], roof[i], 0.029, 0.036, paint, 6)
  box(0, 0.466, 2.225, 0.79, 0.079, 0.043, black)
  box(0, 0.395, 2.229, 0.8, 0.027, 0.042, chrome)
  box(0, 0.675, 2.19, 0.467, 0.123, 0.033, black)
  for (let i = 0; i < 5; i++) box(0, 0.593 + i * 0.042, 2.232, 0.448, 0.005, 0.006, 0x757679)
  box(0, 0.422, 2.272, 0.174, 0.069, 0.009, 0xe4dfc5)
  box(0, 0.685, 2.241, 0.054, 0.038, 0.012, chrome)
  for (let d of [-1, 1]) {
    m.mat = 14
    box(d * 0.916, 0.55, 0, 0.014, 0.028, 2.07, black)
    box(d * 0.69, 0.68, 2.17, 0.189, 0.103, 0.03, chrome)
    box(d * 0.819, 0.655, 2.204, 0.046, 0.079, 0.013, 0xe98632)
    box(d * 0.945, 0.996, 0.836, 0.134, 0.064, 0.074, paint)
    for (let zz of wagon ? [-1.29, -0.32] : [-0.32])
      m.tube([0.848 * d, 0.92, zz], [0.698 * d, 1.468, zz - 0.049], 0.047, 0.031, black, 6)
    if (wagon) box(d * 0.59, 1.584, -0.817, 0.027, 0.024, 0.916, black)
    for (let zz of [-1.24, -0.28]) box(d * 0.898, 0.738, zz, 0.019, 0.024, 0.102, black)
    m.mat = 13
    box(d * 0.608, 0.676, 2.21, 0.121, 0.069, 0.015, [2.63, 2.18, 1.48])
    box(d * 0.678, 0.679, -2.274, 0.147, 0.077, 0.018, [0.45, 0.013, 0.004])
    m.mat = 0
    for (let zz of [-1.465, 1.412]) {
      const axle = (i) => [i * d, 0.321, zz]
      m.tube(axle(0.761), axle(0.946), 0.331, 0.328, rubber, 20)
      m.tube(axle(0.948), axle(0.954), 0.213, 0.199, chrome, 16)
      m.tube(axle(0.955), axle(0.959), 0.165, 0.165, black, 16)
      for (let j = 0; j < 5; j++) {
        let a = j * Math.PI * 0.4 + s / 0.33
        m.tube(axle(0.96), [d * 0.96, 0.321 + 0.174 * cos(a), zz + 0.174 * sin(a)], 0.039, 0.019, chrome, 5)
      }
    }
  }
  // Ambient darkness beneath the chassis.
  m.mat = 0
  box(0, 0.227, 0, 0.783, 0.106, 1.98, black)
  return m
}
