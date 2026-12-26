import test from 'node:test'
import assert from 'node:assert/strict'
import { Tilt, tiltAngle } from '../src/tilt.js'
import { Race, roomCode, grid, interpolate, snapshot, unpack, outcome } from '../src/race.js'
import { tree, bush, grasses } from '../src/vegetation.js'
import { Mesh, random } from '../src/mesh.js'
import { Ride } from '../src/ride.js'
import { Fall } from '../src/fall.js'
import { road } from '../src/road.js'

function reading(deg, rotation = 0, sign = -1) {
  const theta = (rotation * Math.PI) / 180
  const g = 9.81 * sign,
    x = -g * Math.sin((deg * Math.PI) / 180),
    up = g * Math.cos((deg * Math.PI) / 180)
  return {
    accelerationIncludingGravity: {
      x: x * Math.cos(theta) + up * Math.sin(theta) * 0.8,
      y: -x * Math.sin(theta) + up * Math.cos(theta) * 0.8,
      z: up * 0.6,
    },
  }
}
function phone(grant = 'granted') {
  const callbacks = new Set()
  return {
    DeviceMotionEvent: { requestPermission: async () => grant },
    isSecureContext: true,
    screen: { orientation: { angle: 0 } },
    time: 0,
    performance: { now: () => 0 },
    addEventListener: (_, cb) => callbacks.add(cb),
    removeEventListener: (_, cb) => callbacks.delete(cb),
    callbacks,
  }
}
test('tilt follows the right edge in portrait, both landscapes and upside down', () => {
  for (const rot of [0, 90, 180, 270, -90])
    for (const sign of [1, -1])
      for (const deg of [-24, 0, 11, 25]) {
        assert.ok(Math.abs(tiltAngle(reading(deg, rot, sign), rot) - deg) < 1e-6)
      }
  assert.equal(tiltAngle({}, 0), null)
  assert.equal(tiltAngle({ accelerationIncludingGravity: { x: null, y: 0, z: 9.8 } }, 0), null)
  const jolt = reading(0)
  jolt.accelerationIncludingGravity.x += 5
  jolt.acceleration = { x: 5, y: 0, z: 0 }
  assert.ok(Math.abs(tiltAngle(jolt, 0)) < 1e-6)
})
test('permission refusal or a late grant after cancel keeps motion off', async () => {
  let device = phone('denied')
  const tilt = new Tilt(device, () => {})
  await tilt.enable()
  assert.equal(tilt.state, 'denied')
  assert.equal(device.callbacks.size, 0)
  device.DeviceMotionEvent.requestPermission = async () => 'granted'
  const pending = tilt.enable()
  tilt.stop()
  await pending
  assert.equal(device.callbacks.size, 0)
  assert.equal(tilt.state, 'off')
})
test('tilt centers, filters small movements, reverses and neutralizes a stale reading', async () => {
  const device = phone()
  let now = 0
  device.performance.now = () => now
  const tilt = new Tilt(device, () => {})
  await tilt.enable()
  const feed = (deg, n = 28) => {
    for (let i = 0; i < n; i++) {
      now += 16
      for (const cb of device.callbacks) cb(reading(deg, device.screen.orientation.angle))
    }
  }
  feed(6)
  assert.equal(tilt.state, 'on')
  feed(7.8)
  assert.equal(Math.abs(tilt.read(now)), 0)
  feed(22)
  assert.ok(tilt.read(now) > 0.5 && tilt.read(now) < 0.9)
  feed(-21)
  assert.equal(tilt.read(now), -1)
  assert.equal(tilt.read(now + 400), 0)
  device.screen.orientation.angle = 90
  feed(14, 10)
  assert.equal(tilt.state, 'centering')
  feed(-4, 40)
  assert.equal(Math.abs(tilt.read(now)), 0)
  feed(20)
  assert.ok(tilt.read(now) > 0.9)
  tilt.center()
  feed(20)
  assert.equal(Math.abs(tilt.read(now)), 0)
  tilt.stop()
  assert.equal(device.callbacks.size, 0)
})
test('invite codes, links and snapshots handle malformed input', () => {
  assert.equal(roomCode('abcd-efg2'), 'ABCDEFG2')
  assert.equal(roomCode('https://gavi.github.io/fall-line/#race=abcdEFG2'), 'ABCDEFG2')
  assert.equal(roomCode('abc '), '')
  assert.equal(roomCode('00I0OQ99'), '')
  assert.equal(unpack(null), null)
  assert.equal(unpack([1, 2, 3]), null)
  const v = snapshot(grid(true))
  for (let bad of [-1, 2500, NaN, '20', Infinity, null]) assert.equal(unpack([bad, ...v.slice(1)]), null)
})
test('multiplayer riders interpolate separately, with opposing results and consistent draws', () => {
  const a = unpack(snapshot(grid(true))),
    b = unpack(snapshot(grid(false)))
  assert.ok(b.x - a.x > 1.5)
  b.s = 1
  b.time = 0.05
  const middle = interpolate(a, b, 0.025)
  assert.equal(middle.s, 0.5)
  assert.equal(a.s, 0)
  assert.equal(interpolate(a, b, 0.3).s, 1)
  const crash = { reason: 'crash', time: 7 },
    finish = { reason: 'finish', time: 135 }
  assert.equal(outcome(null, crash), 'You win')
  assert.equal(outcome(crash, null), 'You lose')
  assert.equal(outcome(finish, null), 'You win')
  assert.equal(outcome(null, finish), 'You lose')
  assert.equal(outcome(finish, { ...finish, time: 135.001 }), 'Draw')
  assert.equal(outcome(finish, { ...finish, time: 136 }), 'You win')
  assert.equal(outcome(crash, { ...crash, time: 8 }), 'You lose')
})
test('seeded coastal plants have finite normals, continuous bark and bounded leaf coordinates', () => {
  function make() {
    const m = new Mesh(),
      r = random(434)
    tree(m, [0, 0, 0], 8, r, false)
    bush(m, [1, 0, 0], 0.8, r)
    for (let flowers of [true, false]) grasses(m, [2, 0, 0], 1, 0.7, r, 1, 2, flowers)
    return m.array()
  }
  const data = make()
  assert.deepEqual(data, make())
  const mats = new Set()
  for (let i = 0; i < data.length; i += 12) {
    const id = data[i + 9]
    mats.add(id)
    assert.ok(Math.abs(Math.hypot(data[i + 3], data[i + 4], data[i + 5]) - 1) < 0.001)
    assert.ok(data[i + 10] >= 0 && data[i + 10] <= 1)
    assert.ok(data[i + 11] >= 0 && (id === 10 || data[i + 11] <= 1))
  }
  assert.deepEqual(mats, new Set([7, 8, 8.5, 9, 10]))
})
test('the camera follows a rider through the tree line after a car impact near 755 m', () => {
  const p = Object.assign(new Ride(), {
    s: 755,
    x: -1.2,
    heading: 0,
    v: 19.28,
    time: 38.7,
    lean: -0.44,
    crash: 'traffic',
  })
  const f = new Fall(p, 38.7)
  const view = { eye: road(751).at(0, 1.4), look: road(755).F, fov: 1 }
  for (let i = 1; i <= 480; i++) {
    f.step(1 / 120)
    if (i > 240 && i % 12 === 0) {
      const { eye } = f.camera(view, i / 120)
      assert.ok(Math.hypot(...eye.map((v, k) => v - f.center[k])) < 10)
    }
  }
  assert.ok(f.down > 8)
})

test('two riders share a countdown, exchange the final partial step and switch lanes on rematch', (t) => {
  // Queue the outgoing packets to exercise both directions without a signaling service.
  const queue = []
  const flush = () => {
    while (queue.length) queue.shift()()
  }
  function client(host) {
    const elements = new Map()
    const $ = (id) => {
      if (!elements.has(id)) elements.set(id, { close() {}, append() {}, showModal() {} })
      return elements.get(id)
    }
    let local
    const game = {
      audio() {},
      go() {},
      stop() {},
      grid(ride) {
        local = ride
      },
      state: () => local,
    }
    const race = new Race($, game, { location: { hash: '' }, addEventListener() {} })
    race.host = host
    race.phase = 'paired'
    t.after(() => clearTimeout(race.timeout))
    return race
  }
  const a = client(true),
    b = client(false)
  for (const [local, remote] of [
    [a, b],
    [b, a],
  ]) {
    local.link = { open: true, send: (data) => queue.push(() => remote.receive(data)) }
  }
  b.ready()
  flush()
  assert.equal(a.phase, 'paired')
  a.ready()
  flush()
  assert.equal(a.phase, 'countdown')
  assert.equal(b.phase, 'countdown')
  for (const rider of [a, b]) {
    assert.equal(rider.opponent.x, rider === a ? 2.2 : 0.6)
    rider.frame(rider.startAt)
    assert.equal(rider.phase, 'running')
  }
  const first = a.game.state(),
    second = b.game.state()
  Object.assign(first, { time: 2, s: 23.25 })
  a.update(first, a.startAt + 2000)
  flush()
  Object.assign(first, { time: 2.03, s: 23.65 })
  a.update(first, a.startAt + 2030)
  assert.equal(queue.length, 0)
  Object.assign(second, { time: 2.03, s: 21.76 })
  b.update(second, b.startAt + 2030, 'crash')
  flush()
  assert.equal(a.phase, 'ending')
  assert.equal(b.phase, 'ending')
  assert.equal(b.latest.s, first.s)
  assert.equal(a.latest.s, second.s)
  assert.equal(outcome(a.localResult, a.remoteResult), 'You win')
  assert.equal(outcome(b.localResult, b.remoteResult), 'You lose')
  for (const rider of [a, b]) {
    clearTimeout(rider.timeout)
    rider.phase = 'result'
    rider.ready()
  }
  flush()
  assert.equal(a.round, 2)
  assert.equal(b.round, 2)
  assert.equal(a.game.state().x, second.x)
  assert.equal(b.game.state().x, first.x)
  a.receive({ kind: 'ride', round: 1, values: snapshot(second), reason: 'crash' })
  assert.equal(a.phase, 'countdown')
  assert.equal(a.latest.s, 0)
  assert.equal(a.$('gap').textContent, 'Side by side')
})
