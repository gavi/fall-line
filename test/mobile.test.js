import test from 'node:test'
import assert from 'node:assert/strict'
import { phoneGraphics, Resolution } from '../src/quality.js'
import { Mesh, side, sub, dot } from '../src/mesh.js'
import { Ride } from '../src/ride.js'
import { rider } from '../src/rider.js'
import { road } from '../src/road.js'
import { buildSection, section, chunkSize } from '../src/world.js'
import { Race, rivalPose, grid } from '../src/race.js'

test('touch iPhones and iPads select the mobile profile without changing a desktop Mac', () => {
  const device = (platform, maxTouchPoints, coarse) => ({
    navigator: { platform, maxTouchPoints, userAgent: platform },
    matchMedia: () => ({ matches: coarse }),
  })
  assert.ok(phoneGraphics(device('iPhone', 5, false)))
  assert.ok(phoneGraphics(device('MacIntel', 5, false)))
  assert.ok(phoneGraphics(device('Android', 5, true)))
  assert.ok(!phoneGraphics(device('MacIntel', 0, false)))
  const desktop = new Resolution(false)
  for (let i = 0; i < 250; i++) desktop.sample(0.05)
  assert.equal(desktop.scale(393, 852, 3), 2)
})
test('mobile resolution adapts to sustained frame cost and recovers slowly', () => {
  const size = new Resolution(true)
  const scale = () => size.scale(393, 852, 3)
  const initial = scale()
  assert.ok(393 * 852 * initial ** 2 <= 520001)
  size.sample(0.12)
  for (let i = 0; i < 120; i++) size.sample(1 / 60)
  assert.equal(scale(), initial)
  for (let i = 0; i < 150; i++) size.sample(1 / 30)
  assert.ok(scale() < initial)
  const low = scale()
  for (let i = 0; i < 120; i++) size.sample(1 / 60)
  assert.equal(scale(), low)
  for (let i = 0; i < 1000; i++) size.sample(1 / 60)
  assert.equal(scale(), initial)
  assert.equal(size.scale(852, 393, 3), scale())
})
test('incrementally prepared mobile roads match a fresh mesh and keep the visible road surface', () => {
  const pavement = (m) => {
    const points = []
    for (let i = 0; i < m.n; i += 12) if (m.data[i + 9] === 1) points.push(...m.data.subarray(i, i + 3))
    return points
  }
  for (const index of [0, 11, 50]) {
    const full = section(index),
      lite = section(index, true)
    const source = buildSection(index, true)
    let result,
      batches = 0
    do {
      result = source.next()
      batches++
    } while (!result.done)
    assert.ok(batches > 10)
    assert.deepEqual(result.value.array(), lite.array())
    assert.deepEqual(pavement(lite), pavement(full))
    assert.ok(lite.n < full.n * 0.6)
  }
})
test('roadside signs have one painted face that points into each turn on both graphics profiles', () => {
  for (const mobile of [true, false]) {
    for (const [s, dir, material] of [
      [35, 1, 16],
      [95, -1, 16],
      [394, 1, 17],
      [742, -1, 17],
    ]) {
      const r = road(s)
      const origin = r.at(-4.97 * dir, material === 16 ? 2.13 : 1.39)
      const across = side(r.t - 0.17 * dir)
      const mesh = section(Math.floor(s / chunkSize), mobile).array()
      let count = 0
      for (let i = 0; i < mesh.length; i += 12) {
        if (mesh[i + 9] !== material) continue
        const p = sub(mesh.subarray(i, i + 3), origin)
        if (Math.hypot(...p) > 1) continue
        const normal = mesh.subarray(i + 3, i + 6)
        assert.ok(dot(normal, r.F) < -0.95)
        assert.ok(Math.abs(dot(normal, p)) < 0.001)
        assert.ok(Math.abs(mesh[i + 10] - dir * dot(p, across)) < 0.001)
        assert.ok(Math.abs(mesh[i + 11] - p[1]) < 0.001)
        count++
      }
      assert.equal(count, 6)
    }
  }
})

test('reused mobile pose buffers keep the glove contact and rival mesh independent', () => {
  const a = new Mesh(true),
    b = new Mesh(true)
  const p = new Ride()
  rider({ ...p, slide: 1, hand: 1 }, 1, a)
  assert.ok(a.contact)
  const store = a.data,
    groups = a.groups
  rider({ ...p, tuck: 1 }, 2, b)
  rider(p, 2, a)
  assert.equal(a.contact, null)
  assert.equal(a.data, store)
  assert.equal(a.groups, groups)
  assert.notEqual(a.data, b.data)
  assert.ok(a.array().every(Number.isFinite))
  assert.ok(a.n < 0.6 * rider(p, 2).n)
})
test('rival movement follows race time through uneven delivery and stops extrapolating if updates stall', () => {
  const history = [0, 0.05, 0.1, 0.15].map((time) => ({ ...grid(true), time, s: time * 20, x: time }))
  const copy = structuredClone(history)
  for (const t of [0.11, 0.16, 0.22, 0.26]) {
    const pose = rivalPose(history, t)
    assert.ok(Math.abs(pose.s - t * 20) < 0.001)
    assert.ok(Math.abs(pose.x - t) < 0.001)
  }
  assert.ok(rivalPose(history, 5).s <= 5.4)
  assert.deepEqual(history, copy)
})

function roomTab({ hash = '', state = null } = {}) {
  const elements = new Map(),
    listeners = {}
  const $ = (id) => {
    if (!elements.has(id))
      elements.set(id, {
        showModal() {
          this.open = true
        },
        close() {
          this.open = false
        },
        focus() {},
        append() {},
        before() {},
      })
    return elements.get(id)
  }
  let shared, copied
  const page = {
    location: { hash, protocol: 'https:', origin: 'https://example.com', pathname: '/play/', search: '' },
    history: {
      state,
      replaceState(data) {
        this.state = data
      },
    },
    navigator: {
      async share(data) {
        shared = data.url
      },
      clipboard: {
        async writeText(url) {
          copied = url
        },
      },
    },
    document: {
      hidden: false,
      addEventListener(k, cb) {
        listeners[k] = cb
      },
    },
    addEventListener(k, cb) {
      listeners[k] = cb
    },
  }
  const race = new Race($, { home() {}, audio() {} }, page)
  return { race, page, $, listeners, links: () => [shared, copied] }
}
test('host share and copy produce the same direct guest invite and reload can reopen its code', async () => {
  const host = roomTab()
  Object.assign(host.race, { host: true, code: 'ABCD2345', phase: 'waiting' })
  host.race.rememberRoom()
  host.race.invite()
  await host.race.share()
  await host.race.copy()
  const [url, copy] = host.links()
  assert.equal(url, copy)
  assert.match(url, /^https:\/\/example.com\/play\/\?v=[0-9.]+#race=ABCD2345$/)
  const guest = roomTab({ hash: new URL(url).hash })
  assert.equal(guest.$('directRace').hidden, false)
  assert.equal(guest.$('chooseRace').hidden, true)
  assert.equal(guest.race.code, host.race.code)
  assert.equal(guest.race.phase, 'lobby')
  const restored = roomTab({ state: host.page.history.state })
  assert.equal(restored.$('retryRace').textContent, 'Reopen room')
  assert.equal(restored.race.code, host.race.code)
  restored.race.leave()
  assert.equal(restored.page.history.state, null)
  const expired = roomTab({ state: { fallLine: { ...host.page.history.state.fallLine, expires: 1 } } })
  assert.equal(expired.race.phase, 'solo')
})
test('switching apps while ready keeps the pair connected without an unattended start', () => {
  const host = roomTab(),
    guest = roomTab()
  const { race, page, listeners } = guest
  Object.assign(race, {
    phase: 'paired',
    host: false,
    link: { open: true, send: (m) => host.race.receive(m) },
  })
  Object.assign(host.race, { phase: 'paired', host: true })
  race.ready()
  assert.equal(host.race.theirs, true)
  page.document.hidden = true
  listeners.visibilitychange()
  assert.equal(race.mine, false)
  assert.equal(host.race.theirs, false)
  assert.equal(host.race.phase, 'paired')
  assert.equal(race.phase, 'paired')
})
