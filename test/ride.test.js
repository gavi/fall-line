import test from 'node:test'
import assert from 'node:assert/strict'
import { road, width, length, gates } from '../src/road.js'
import { Ride, baseline } from '../src/ride.js'
import { section, chunkSize } from '../src/world.js'
import { Fall } from '../src/fall.js'
import { collision, vehicle, upcoming } from '../src/traffic.js'
import { ground, Terrain, railAt } from '../src/terrain.js'
import { Mesh, sub, norm, dot, up, lerp, shift, cross } from '../src/mesh.js'
import { rider, boardFrame } from '../src/rider.js'
import { skatingPose, body, len } from '../src/pose.js'
const step = 1 / 120
const coast = { steer: 0, tuck: false, slide: false, brake: false }
function advance(p, seconds, input = {}, tuning = {}) {
  let controls = { ...coast, ...input },
    setup = { ...baseline, ...tuning }
  for (let i = 0; i < seconds * 120 && !p.crash && p.s < length; i++) p.step(step, controls, setup)
  return p
}
test('gravity accelerates a stationary board, including after a full stop', () => {
  let p = advance(new Ride(), 6, { brake: true })
  assert.equal(p.v, 0)
  const stop = p.s
  advance(p, 5)
  assert.ok(p.v > 3 && p.s > stop)
})
test('releasing the brake on either shoulder lets gravity pull the board back into motion', () => {
  for (let x of [-4.47, 4.47])
    for (let s = 0; s < 2200; s += 100) {
      const p = Object.assign(new Ride(), { x, s, v: 0, heading: 0, lean: 0, brake: 1 })
      advance(p, 5)
      assert.ok(p.v > 0.25 && p.s > s)
    }
})
test('tucking reduces drag, and the resistance control changes speed', () => {
  const plain = advance(new Ride(), 4)
  const compact = advance(new Ride(), 4, { tuck: true })
  const highDrag = advance(new Ride(), 4, {}, { drag: 1.45 })
  assert.equal(compact.crash, null)
  assert.ok(plain.v * 3.6 > 49 && plain.v * 3.6 < 52)
  assert.ok(compact.v > plain.v + 1 && highDrag.v < plain.v)
})
test('upright coasting carries speed through the opening bends with steering alone', () => {
  const p = new Ride()
  const mph = () => p.v * 2.23694
  const speeds = []
  for (let i = 1; i <= 25 * 120; i++) {
    // Follow the right lane past the first car without using the tuck.
    const steer = Math.max(-1, Math.min(1, (1.2 - p.x) * 0.36 - p.heading * 1.3))
    p.step(step, { ...coast, steer }, baseline)
    if (i % (5 * 120) === 0) speeds.push(mph())
  }
  assert.equal(p.crash, null)
  assert.equal(p.tuck, 0)
  const [five, ten, fifteen, , twentyFive] = speeds
  assert.ok(five > 31 && ten > 33)
  assert.ok(fifteen > ten + 1 && twentyFive > fifteen + 3)
  assert.ok(twentyFive > 39 && twentyFive < 42)
})
test('the same upright rider gains speed on a steep pitch and slows when the grade eases', () => {
  function acceleration(s, mph) {
    const v = mph / 2.23694
    const p = Object.assign(new Ride(), { s, v, x: 0, heading: 0, lean: 0 })
    advance(p, step)
    return (p.v - v) / step
  }
  // Near-straight sections at 14.1%, 10.3% and 5.3% grade.
  assert.ok(acceleration(140, 29) > 0.35)
  assert.ok(acceleration(43, 40) > 0.3)
  assert.ok(acceleration(509, 40) < -0.3)
})
test('a sustained tuck builds speed progressively through the opening bends', () => {
  const p = new Ride()
  const initialSpeed = p.v
  const tuck = { tuck: true }
  advance(p, step, tuck)
  assert.ok(p.v > initialSpeed && p.v - initialSpeed < 0.04)
  advance(p, 1 - step, tuck)
  assert.ok(p.v * 3.6 > 53 && p.v * 3.6 < 57)
  advance(p, 1, tuck)
  assert.ok(p.v * 3.6 > 68 && p.v * 3.6 < 72)
  advance(p, 2, tuck)
  assert.ok(p.v * 3.6 > 84 && p.v * 3.6 < 88)
  assert.equal(p.crash, null)
  assert.ok(p.s > 70) // The faster board covers more road in the same four seconds.
})

test('the board first regains grip and then accelerates out of a slide at 48 km/h', () => {
  const p = Object.assign(new Ride(), {
    s: 150, v: 48 / 3.6, x: 1.2, slide: 1, slip: -0.86, heading: 0, lean: 0,
  })
  const tuck = { tuck: true }
  advance(p, 0.2, tuck)
  assert.ok(p.v * 3.6 < 48 && Math.abs(p.slip) > 0.32)
  advance(p, 1.8, tuck)
  assert.ok(p.v * 3.6 > 60 && p.v * 3.6 < 65 && Math.abs(p.slip) < 0.01)
  assert.equal(p.crash, null)
})

test('tapping tuck cannot stack speed and the assist fades at high speed', () => {
  const taps = new Ride()
  for (let i = 0; i < 10; i++) {
    advance(taps, 0.1, { tuck: true })
    advance(taps, 0.1)
  }
  assert.ok(taps.v < advance(new Ride(), 2, { tuck: true }).v)
  const fast = Object.assign(new Ride(), { s: 102, v: 31, tuck: 1, heading: 0, lean: 0 })
  advance(fast, 0.25, { tuck: true })
  assert.ok(fast.v < 31 && fast.v > 29 && fast.edge === 0)
})

test('a brake or slide overrides tuck and gravel cuts the extra pull', () => {
  for (const key of ['slide', 'brake']) {
    const slowing = advance(new Ride(), 1, { [key]: true })
    const together = advance(new Ride(), 1, { [key]: true, tuck: true })
    assert.equal(slowing.v, together.v)
    assert.ok(slowing.v < new Ride().v)
    const committed = Object.assign(new Ride(), { tuck: 1 })
    const initial = committed.v
    advance(committed, 0.2, { [key]: true, tuck: true })
    assert.ok(committed.v < initial)
  }
  const gravel = Object.assign(new Ride(), { s: 43, x: 4.46, lean: 0, tuck: 1, heading: 0 })
  const initial = gravel.v
  advance(gravel, 0.25, { tuck: true })
  assert.ok(gravel.v < initial && gravel.edge > 0 && !gravel.crash)
})

test('turn input shifts weight before the board changes course', () => {
  const p = new Ride(),
    start = p.lean
  advance(p, step, { steer: 1 })
  assert.ok(p.lean > start && p.lean < 0)
  const left = advance(new Ride(), 0.65, { steer: -1 })
  const right = advance(new Ride(), 0.65, { steer: 1 })
  assert.ok(left.x + 1 < right.x && left.heading < right.heading)
})
test('a speed check yaws the board, records slide distance and recovers grip', () => {
  const p = advance(new Ride(), 0.8, { slide: true })
  assert.ok(p.v < 9 && p.skid > 3 && Math.abs(p.slip) > 0.6)
  const distance = p.skid
  advance(p, 1.2)
  assert.ok(p.longest >= distance && p.skid === 0 && Math.abs(p.slip) < 0.02)
})
test('grip limits cornering and a narrow shoulder still allows a save', () => {
  const low = advance(new Ride(), 0.5, { steer: 1 }, { grip: 0.55 })
  const high = advance(new Ride(), 0.5, { steer: 1 }, { grip: 1.25 })
  assert.ok(high.heading > low.heading)
  const p = Object.assign(new Ride(), { x: width + 0.07, heading: -0.084, lean: 0 })
  const v = p.v
  advance(p, 0.07, { steer: -1 })
  assert.ok(p.v < v && p.crash === null)
  advance(p, 0.85, { steer: -1 })
  assert.ok(p.x < width && p.crash === null)
})
test('a missed turn ends the run without reflecting the board back onto the road', () => {
  const p = advance(new Ride(), 4, { steer: 1 })
  assert.equal(p.crash, 'cliff')
  assert.ok(p.x > 5 && p.heading > 0 && p.v > 10)
  const save = { ...p }
  advance(p, 1, { steer: -1 })
  assert.deepEqual({ ...p }, save)
  assert.equal(advance(new Ride(), 4, { steer: -1 }).crash, 'bank')
  const q = advance(Object.assign(new Ride(), { s: 101 }), 4, { steer: 1 })
  assert.ok(railAt(q.s))
  assert.equal(q.crash, 'rail')
})
test('traffic follows time, can be avoided and can be disabled', () => {
  const hit = advance(new Ride(), 12)
  assert.equal(hit.crash, 'traffic')
  assert.ok(Math.abs(upcoming(hit.s, hit.time).s - hit.s) < 2.8)
  assert.equal(collision({ ...hit, x: 1.5 }), false)
  assert.equal(advance(new Ride(), 12, {}, { traffic: false }).crash, null)
  const dodge = advance(new Ride(), 6.33)
  advance(dodge, 0.65, { steer: 1 })
  advance(dodge, 3.66)
  assert.equal(dodge.crash, null)
  assert.ok(dodge.s > 124)
  for (let i = 0; i < 5; i++) assert.ok(vehicle(85, i).array().every(Number.isFinite))
})
test('gravity and the rendered cliff triangles agree at contact points', () => {
  const groundMesh = new Terrain(0)
  for (let s = 0; s < 90; s += 3) {
    let p = road(s).at(2)
    assert.ok(Math.abs(p[1] - groundMesh.sample(p).h) < 0.01)
    const a = ground(s, 1),
      b = ground(s + 3, 1)
    for (let i = 1; i < a.length; i++) {
      let x = lerp(lerp(a[i - 1], a[i], 0.47), b[i], 0.23)
      if (x[1] < 0) continue
      let { h, normal } = groundMesh.sample(x)
      assert.ok(Math.abs(h - x[1]) < 0.001)
      assert.ok(normal[1] > 0)
    }
  }
})
function near(actual, expected, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) < epsilon, 'expected ' + expected + ', got ' + actual)
}
function checkSkeleton(j) {
  const top = lerp(j['s-1'], j.s1, 0.5)
  near(len(sub(j.s1, j['s-1'])), body.shoulders)
  near(len(sub(j.p1, j['p-1'])), body.pelvis)
  near(len(sub(top, j.hip)), body.torso)
  near(len(sub(top, j.head)), body.headRise)
  for (const d of [-1, 1]) {
    for (const [a, b, size] of [
      ['s', 'e', body.upperArm],
      ['e', 'w', body.forearm],
      ['p', 'k', body.thigh],
      ['k', 'f', body.shin],
    ]) {
      near(len(sub(j[a + d], j[b + d])), size)
    }
  }
}
test('arm and leg lengths stay fixed and shoe pivots stay on the deck across 360 stances', () => {
  near(body.ankle + body.shin + body.thigh + body.torso + body.headRise + body.crown, body.height)
  for (const hand of [-1, 1])
    for (const lean of [-1, -0.5, 0, 0.5, 1])
      for (const tuck of [0, 0.5, 1])
        for (const slide of [0, 0.2, 0.6, 0.76, 0.96, 1])
          for (const brake of [0, 1]) {
            const p = { ...new Ride(), hand, lean, tuck, slide, brake, slip: hand * slide * 1.18 }
            const { j, feet } = skatingPose(p, 2)
            checkSkeleton(j)
            for (const d of [-1, 1]) {
              const shoe = feet[d]
              const toe = shift(shoe.root, shoe.toe, body.toePivot)
              near(toe[1] + 0.145 * lean * toe[0], 0.119)
              near(len(sub(j['f' + d], shift(shoe.root, shoe.up, body.sole + body.ankle))), 0)
            }
            if (slide >= 0.94) near(j['w' + hand][1], 0.056)
          }
})
test('the rear glove trails the hip and either glove can take the slide', () => {
  for (const tuck of [0, 0.5, 1]) {
    const { j } = skatingPose({ ...new Ride(), lean: 0, tuck })
    const side = norm(sub(j.s1, j['s-1']))
    const spine = sub(lerp(j.s1, j['s-1'], 0.5), j.hip)
    const back = norm(cross(side, spine))
    assert.ok(dot(sub(j.w1, j.hip), back) > 0.17)
    assert.ok(dot(sub(j['w-1'], j.hip), back) < -0.24)
    assert.ok(j['w-1'][1] < j.w1[1] - 0.14)
    assert.ok(Math.abs(dot(sub(j.w1, j.hip), side)) < 0.26)
    assert.ok(Math.abs(dot(sub(j['w-1'], j.hip), side)) < 0.35)
  }
  for (const hand of [-1, 1]) {
    const { j, hands } = skatingPose({ ...new Ride(), hand, lean: hand * 0.6, slide: 1, slip: hand * 0.95 })
    near(j['w' + hand][1], 0.056)
    assert.equal(hands[hand].down, 1)
    assert.equal(hands[-hand].down, 0)
    assert.ok(j['w' + -hand][2] > j.hip[2] + 0.15)
  }
})
test('the shirt is connected with openings only at the neck, hem and cuffs', () => {
  for (const mobile of [false,true]) for (const stance of [{}, { tuck: 1 }, { slide: 1, hand: -1 }, { slide: 1, hand: 1 }]) {
    const data = rider({ ...new Ride(), ...stance }, 1, new Mesh(mobile)).array()
    const edges = new Map(),
      points = new Map()
    const point = (i) => {
      const key = data[i] + ',' + data[i + 1] + ',' + data[i + 2]
      if (!points.has(key)) points.set(key, points.size)
      return points.get(key)
    }
    for (let i = 0; i < data.length; i += 36)
      if (data[i + 9] === 12) {
        const tri = [point(i), point(i + 12), point(i + 24)]
        for (let k = 0; k < 3; k++) {
          const a = tri[k],
            b = tri[(k + 1) % 3]
          const name = Math.min(a, b) + ':' + Math.max(a, b)
          const link = edges.get(name)
          if (link) {
            assert.deepEqual(link, [b, a])
            edges.set(name, null)
          } else {
            assert.equal(link, undefined)
            edges.set(name, [a, b])
          }
        }
      }
    const next = new Map([...edges.values()].filter(Boolean)),
      loops = []
    while (next.size) {
      const first = next.keys().next().value
      let x = first,
        count = 0
      do {
        assert.ok(next.has(x))
        const y = next.get(x)
        next.delete(x)
        x = y
        count++
      } while (x !== first)
      loops.push(count)
    }
    assert.deepEqual(
      loops.sort((a, b) => a - b),
      mobile ? [28,28,32,32] : [36, 36, 48, 48],
    )
  }
})

test('release preserves the riding pose, including the hand and shoe orientation on either side', () => {
  for (const posture of [
    { tuck: 1 },
    { lean: -1, brake: 1 },
    { slide: 1, hand: 1, slip: 0.88, lean: 0.7 },
    { slide: 1, hand: -1, slip: -0.92, lean: -0.7 },
  ]) {
    const p = Object.assign(new Ride(), { s: 14, x: 5.01, heading: 0.46, v: 13, crash: 'cliff' }, posture)
    const f = new Fall(p),
      h = f.human,
      stance = skatingPose(p),
      frame = boardFrame(p)
    for (const [name, pos] of Object.entries(stance.j)) near(len(sub(frame.map(pos), f.j[name])), 0)
    let prev = f.release.blend(h.pose, 0)
    for (const d of [-1, 1]) {
      near(len(sub(prev.feet[d].root, frame.map(stance.feet[d].root))), 0)
      near(dot(prev.hands[d].finger, sub(frame.map(stance.hands[d].finger), frame.origin)), 1)
    }
    for (let i = 0; i < 120; i++) {
      const old = h.joints.slice(6).map((q) => q.value)
      f.step(step)
      const pose = f.release.blend(h.pose, f.time)
      for (const d of [-1, 1]) {
        assert.ok(dot(prev.hands[d].finger, pose.hands[d].finger) > 0.96)
        assert.ok(dot(prev.feet[d].toe, pose.feet[d].toe) > 0.96)
      }
      prev = pose
      for (const q of h.joints.slice(6)) {
        const v = old[q.i - 6]
        // A deep slide may begin outside the relaxed range. Only allow inward motion.
        assert.ok(q.value >= Math.min(q.lo, v) - 1e-8 && q.value <= Math.max(q.hi, v) + 1e-8)
        assert.ok(Math.abs(q.value - v) <= step * q.speed + 1e-8)
        if (i > 30) assert.ok(q.value >= q.lo - 1e-8 && q.value <= q.hi + 1e-8)
      }
    }
  }
})
const initial = { eye: road(0).at(0, 1.5), look: road(0).F, up, fov: 1 }
function tumble(p) {
  const fall = new Fall(p, 0)
  let contacts = 0,
    maxGap = 0
  for (let i = 0; i < 120 * 34 && !fall.done; i++) {
    fall.step(step)
    checkSkeleton(fall.j)
    for (const q of fall.human.joints.slice(6)) {
      assert.ok(q.value >= q.lo - 1e-8 && q.value <= q.hi + 1e-8, q.name + ' exceeded its angular limit')
    }
    if (fall.hit > 1) contacts++
    let a = sub(fall.j.hip, fall.j.tail)
    maxGap = Math.max(maxGap, Math.sqrt(dot(a, a)))
    if (i % 48 === 0) {
      const camera = fall.camera(initial, i * step)
      assert.ok([...camera.look, ...camera.eye].every(Number.isFinite))
      assert.ok(
        fall
          .mesh(i * step)
          .array()
          .every(Number.isFinite),
      )
      const spine = sub(fall.j.head, fall.j.hip)
      assert.ok(dot(spine, spine) > 0.24 && dot(spine, spine) < 0.9)
    }
  }
  assert.ok(fall.done && contacts > 0 && maxGap > 1.2)
  return fall
}
test('a cliff fall has asymmetric leg movement and a protective response before impact', () => {
  const f = new Fall(advance(new Ride(), 3, { steer: 1 }))
  const q = f.human.parts
  let difference = 0,
    raised = 0,
    firstHit = false
  for (let i = 0; i < 4 * 120; i++) {
    f.step(step)
    difference = Math.max(difference, Math.abs(q.knee1.value - q['knee-1'].value))
    raised = Math.max(raised, q.shoulder1.value)
    if (f.human.hit > 3) {
      firstHit = true
      break
    }
  }
  assert.ok(firstHit && difference > 0.45 && raised > 1.1)
  assert.ok(f.human.shock > 0.25)
})
test('the rider releases the deck and falls down the cliff into the water', () => {
  const f = tumble(advance(new Ride(), 3, { steer: 1 }))
  assert.ok(f.down > 200 && f.splash > 1)
  assert.ok(f.mesh(f.time).array().every(Number.isFinite))
})
test('bank, rail and vehicle impacts leave a stable body and an independent board', () => {
  const bank = tumble(advance(new Ride(), 4, { steer: -1 }))
  const rail = tumble(advance(Object.assign(new Ride(), { s: 101 }), 4, { steer: 1 }))
  const car = tumble(advance(new Ride(), 12))
  assert.ok(bank.down < 5 && rail.down < 5 && car.traffic)
})
test('all course stations, apex estimates and rider meshes stay finite', () => {
  for (let i = 0; i < length; i += 0.5) {
    let a = road(i),
      b = road(i + 0.5)
    assert.ok(a.grade > 0 && a.p[1] > b.p[1] && Math.abs(a.k) < 0.07)
  }
  for (let gate of gates) assert.ok(gate.k > 0 && Math.abs(road(gate.apex).k) === gate.k)
  for (let input of [
    coast,
    { tuck: true },
    { slide: true, steer: 1 },
    { slide: true, steer: -1 },
    { brake: true },
  ]) {
    let p = advance(new Ride(), 0.75, input)
    assert.ok(rider(p, 2).array().every(Number.isFinite))
  }
  for (let i = -1; i <= Math.ceil(length / chunkSize) + 9; i++) {
    let data = section(i).array()
    assert.ok(data.length > 0 && data.length % 36 === 0 && data.every(Number.isFinite))
  }
})

test('short slides and steering in the right lane can finish the entire course with traffic', () => {
  const p = new Ride()
  while (p.s < length && !p.crash && p.time < 240) {
    const next = gates.find((bend) => bend.apex > p.s + 2)
    const advisory = next ? Math.sqrt((0.91 * 9.81 * baseline.grip) / next.k) : Infinity
    const slide = Boolean(next && next.apex - p.s < p.v * 2.9 && p.v > advisory * 0.96)
    const steer = Math.max(-1, Math.min(1, (1.4 - p.x) * 0.35 - p.heading * 1.1))
    p.step(step, { ...coast, steer, tuck: !slide, slide }, baseline)
  }
  assert.equal(p.s, length)
  assert.equal(p.crash, null)
  assert.ok(p.longest > 3 && p.time < 190)
})

test('stereo mix follows speed, grip, nearby traffic and loss of wheel contact', async () => {
  const { mixRide } = await import('../src/audio.js')
  const p = new Ride()
  const quiet = mix => Object.values(mix).every(([level]) => level === 0)
  assert.ok(quiet(mixRide(p, false)))
  const slow = mixRide(p, true)
  p.v = 24
  const fast = mixRide(p, true)
  assert.ok(fast.air[0] > slow.air[0] && fast.wheels[1] > slow.wheels[1])
  assert.equal(fast.scrub[0], 0)
  assert.equal(fast.pass[0], 0)
  p.slip = 1
  p.approach = 1
  const slide = mixRide(p, true)
  assert.ok(slide.scrub[0] > 0 && slide.pass[0] > 0 && slide.pass[2] < 0)
  p.approach = -1
  assert.ok(mixRide(p, true).motor[1] < slide.motor[1])
  const fall = mixRide(p, false, { velocity: 15 })
  assert.equal(fall.wheels[0] + fall.deck[0] + fall.pass[0] + fall.scrub[0], 0)
  assert.ok(fall.air[0] > 0)
  assert.ok(quiet(mixRide(p, false, { splash: 0.1 })))
  assert.ok(quiet(mixRide(p, false, { done: true })))
})
