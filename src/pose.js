import {
  up,
  add,
  sub,
  norm,
  mul,
  shift,
  dot,
  cross,
  lerp,
  cos,
  sin,
  abs,
  sqrt,
  max,
  clamp,
  smooth,
  side,
  forward,
  mix,
} from './mesh.js'

// Artist's skeletal dimensions in metres. The static reference stance is
// 1.78 m barefoot, measured from heel to crown, before shoes or helmet.
export const body = Object.freeze({
  height: 1.78,
  ankle: 0.084,
  shin: 0.437,
  thigh: 0.439,
  torso: 0.482,
  shoulders: 0.37,
  pelvis: 0.19,
  upperArm: 0.33,
  forearm: 0.26,
  hand: 0.185,
  headRise: 0.218,
  crown: 0.12,
  sole: 0.021,
  toePivot: 0.198,
})
export const len = (v) => Math.hypot(...v)
export const axes =
  (o, x, y, z) =>
  ([a, b, c]) =>
    shift(shift(shift(o, x, a), y, b), z, c)
export const eachSide = [-1, 1]
const strip = (p, axis) => shift(p, axis, -dot(p, axis))
const unitOr = (p, backup) => (len(p) < 1e-6 ? norm(backup) : norm(p))

// Solve the two-link triangle in the plane defined by the bend pole.
// Only the end target can be clamped. Bone lengths never scale with reach.
function joint(base, goal, pole, a, b) {
  const delta = sub(goal, base)
  const axis = unitOr(delta, up)
  const distance = clamp(len(delta), abs(a - b) + 0.003, a + b - 0.001)
  const along = (a * a - b * b + distance * distance) / (2 * distance)
  const out = sqrt(max(0, a * a - along * along))
  const bend = unitOr(strip(pole, axis), cross(axis, abs(axis[1]) < 0.9 ? up : [1, 0, 0]))
  return [shift(shift(base, axis, along), bend, out), shift(base, axis, distance)]
}

// Board coordinates are right, up and back. The left foot is the lead foot.
// Both sole planes follow the deck's roll, including while the deck is yawed.
export function skatingPose(p, clock = 0) {
  const j = {},
    feet = {},
    hands = {}
  const lean = clamp(p.lean, -1, 1),
    check = smooth(p.slide / 0.94),
    tuck = smooth(p.tuck) * (1 - check),
    s = p.hand
  const brake = p.brake * (1 - check) * (1 - tuck)
  const low = abs(lean)
  const deckUp = norm([0.145 * lean, 1, 0]),
    deckX = [deckUp[1], -deckUp[0], 0]
  const step = body.ankle + body.sole
  const motion = 0.006 * sin(clock * 3.65) + 0.003 * cos(0.6 * p.s)
  const hip = (j.hip = [
    mix(-0.069 + lean * 0.201, -0.052 + s * 0.278 + lean * 0.044, check),
    mix(0.895 - 0.058 * low - 0.151 * tuck + 0.056 * brake + motion, 0.509 + 0.005 * sin(3 * clock), check),
    mix(0.051 + tuck * 0.106 - 0.059 * brake, 0.082, check),
  ])
  const pelvisYaw = mix(0.836 - 0.258 * tuck - 0.14 * p.slip, s > 0 ? -0.075 : 0.704, check)
  const pelvisX = side(pelvisYaw)
  for (const d of eachSide) {
    const lead = d < 0
    const lift = lead ? 0 : (s > 0 ? 0.782 : 0.223) * check + 0.299 * tuck
    const yaw = lead ? 0.258 - 0.12 * check : 1.097 - 0.362 * tuck - (s > 0 ? 0.668 : 0.372) * check
    const x = lead ? -0.034 : -0.051
    const heel = [x, 0.119 - 0.145 * lean * x, lead ? -0.27 : 0.279]
    const dir = add(mul(deckX, sin(yaw)), [0, 0, -cos(yaw)])
    const toe = add(mul(dir, cos(lift)), mul(deckUp, -sin(lift)))
    const shoeUp = add(mul(dir, sin(lift)), mul(deckUp, cos(lift)))
    const root = shift(heel, sub(dir, toe), body.toePivot)
    const across = cross(toe, shoeUp)
    const ankle = shift(root, shoeUp, step)
    feet[d] = { root, across, up: shoeUp, toe }
    const socket = (j['p' + d] = shift(hip, pelvisX, d * body.pelvis * 0.5))
    const pole = lead
      ? [0.09 + 0.17 * lean - 0.14 * tuck, 0.39 + 0.39 * check, -1]
      : lerp(
          [0.94 + 0.18 * lean, 0.085, -0.355 - 0.86 * tuck],
          s > 0 ? [0.84, 0.45, -1.04] : [0.63, -0.372, -0.331],
          check,
        )
    const [knee, foot] = joint(socket, ankle, pole, body.thigh, body.shin)
    j['k' + d] = knee
    j['f' + d] = foot
  }

  // Bank the spine, turn the rib cage and keep the helmet aimed along the road.
  const pitch = mix(0.548 + 0.081 * low + 0.733 * tuck - 0.226 * brake, 0.789, check)
  const roll = mix(lean * (0.497 - 0.19 * tuck), s * 0.827 + 0.051 * lean, check)
  const yaw = mix(0.469 * (1 - tuck) + 0.054 * brake, -s * 0.434, check)
  const X0 = [cos(roll), -sin(roll), 0],
    tilted = [sin(roll), cos(roll), 0]
  const Y = add(mul(tilted, cos(pitch)), [0, 0, -sin(pitch)])
  const Z0 = cross(X0, Y)
  const X = add(mul(X0, cos(yaw)), mul(Z0, sin(yaw))),
    Z = cross(X, Y)
  const T = axes(hip, X, Y, Z)
  const top = T([0, body.torso, 0])
  const lookYaw = 0.075 + 0.11 * lean - 0.82 * p.slip
  const face = forward(lookYaw)
  const headAxis = norm(add(mul(Y, 0.65), add(mul(up, 0.41), mul(face, 0.24))))
  j.head = shift(top, headAxis, body.headRise)
  const hx = side(lookYaw)
  const hu = norm(shift(shift(up, hx, 0.145 * lean + 0.16 * check * s), face, 0.053 + 0.166 * tuck))
  const hz = norm(cross(hx, hu))
  const head = { x: cross(hu, hz), y: hu, z: hz }

  for (const d of eachSide) {
    const plant = s === d
    const shoulder = (j['s' + d] = T([body.shoulders * 0.5 * d, body.torso, 0]))
    const wave = sin(2.7 * clock + d + 0.15 * p.s)
    // Keep the rear glove beside the back hip and float the leading
    // hand along the front thigh. The reach opens up under lateral load.
    const lead = d < 0
    const balance = smooth((low - 0.12) / 0.9)
    const open = 0.129 * balance + 0.153 * brake
    const cruising = lead
      ? T([-0.34 - open, 0.034 + 0.076 * balance + 0.126 * brake + 0.009 * wave, -0.268 - 0.085 * balance])
      : T([0.241 + open, -0.016 + 0.043 * balance + 0.116 * brake + 0.009 * wave, 0.179 - 0.069 * balance])
    const tucked = lead ? T([-0.215, 0.069, -0.278]) : T([0.068, 0.009, 0.231])
    let wrist = lerp(cruising, tucked, tuck)
    let elbow = add(mul(X, d * (lead ? 0.42 : 0.71)), mul(Z, lead ? 0.96 : 0.64))
    elbow = lerp(elbow, add(mul(X, d * 0.81), mul(Z, 0.58)), tuck)
    let down = 0
    if (plant) {
      // Let the elbow open as the puck meets the pavement. The arm reaches
      // from the lowered shoulder, not from an extrapolated elbow position.
      const target = [shoulder[0] + d * 0.155, 0.056, shoulder[2] + 0.129]
      wrist = lerp(wrist, target, check)
      elbow = lerp(elbow, [d * 0.53, 0.16, 0.91], check)
      down = smooth((check - 0.61) / 0.39)
    } else {
      wrist = lerp(wrist, T([d * 0.29, -0.019, 0.171]), check)
      elbow = lerp(elbow, add(mul(X, d * 0.8), mul(Z, 0.58)), check)
    }
    // Move around the outside of the hip on the way to the pavement.
    const sweep = sin(Math.PI * check)
    wrist = shift(wrist, X, d * sweep * (plant ? 0.124 + 0.365 * tuck : 0.105))
    const [e, w] = joint(shoulder, wrist, elbow, body.upperArm, body.forearm)
    j['e' + d] = e
    j['w' + d] = w
    const base = norm(sub(w, e))
    const grip = norm(add(mul(X, -d), mul(Y, -0.25)))
    const loose = norm(shift(base, Y, -0.22))
    let finger = norm(lerp(loose, grip, lead ? 0 : 0.83 * tuck))
    finger = norm(lerp(finger, [d * 0.82, -0.05, -0.57], down))
    if (lead) finger = norm(lerp(finger, face, tuck * 0.32))
    const palm = norm(add(mul(X, -d * (lead ? 0.93 : 0.52)), mul(Z, lead ? -0.32 : -0.85)))
    const normal = norm(lerp(palm, [0, -1, 0], down))
    hands[d] = { finger, down, normal, curl: (0.33 - 0.16 * tuck) * (1 - down) }
  }
  return { j, feet, hands, head }
}
