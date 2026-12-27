import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { Pair } from '../src/pair.js'
import { grid, snapshot } from '../src/race.js'
import worker, { RaceRoom, validPacket } from '../relay/worker.js'

function pairing(t, host = false, id = 'f'.repeat(32)) {
  const direct = new EventEmitter()
  direct.metadata = { relay: id }
  const events = [],
    sent = [],
    sockets = []
  direct.send = (packet) => sent.push(['direct', packet])
  direct.close = () => direct.emit('close')
  class Socket {
    readyState = 1
    constructor(url) {
      this.url = url
      sockets.push(this)
    }
    send(packet) {
      sent.push(['relay', JSON.parse(packet)])
    }
    close() {
      this.readyState = 3
      this.onclose()
    }
  }
  const pair = new Pair(
    direct,
    host,
    {
      open: (viaRelay) => events.push(viaRelay ? 'relay' : 'direct'),
      data: (value) => events.push(value.kind),
      retry: () => events.push('retry'),
      lost: () => events.push('lost'),
    },
    'wss://example.com',
    Socket,
  )
  t.after(() => pair.close())
  return { pair, direct, events, sent, sockets }
}
test('direct pairing avoids any relay connection, and older invites still pair', (t) => {
  const a = pairing(t),
    b = pairing(t, true)
  a.direct.emit('open')
  b.direct.emit('open')
  assert.equal(b.pair.open, false)
  b.direct.emit('data', a.sent[0][1])
  assert.deepEqual(a.events, ['direct'])
  assert.deepEqual(b.events, ['direct'])
  assert.equal(a.sockets.length + b.sockets.length, 0)
  const old = pairing(t, true, '')
  old.direct.emit('open')
  assert.deepEqual(old.events, ['direct'])
})
test('a stalled direct connection falls back once, and late direct events are ignored', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const a = pairing(t),
    b = pairing(t, true)
  t.mock.timers.tick(4499)
  assert.equal(a.sockets.length, 0)
  t.mock.timers.tick(1)
  a.direct.emit('error', new Error('no direct connection'))
  assert.equal(a.sockets.length, 1)
  const [guest, host] = [a.sockets[0], b.sockets[0]]
  assert.equal(guest.url.replace('/guest', '/host'), host.url)
  host.onmessage({ data: 'paired' })
  guest.onmessage({ data: 'paired' })
  host.onmessage({ data: JSON.stringify(a.sent[0][1]) })
  a.direct.emit('open')
  b.direct.emit('data', { kind: 'leave' })
  b.direct.emit('error', new Error('late ICE failure'))
  assert.deepEqual(a.events, ['retry', 'relay'])
  assert.deepEqual(b.events, a.events)
  guest.bufferedAmount = 4096
  a.pair.send({ kind: 'ride', round: 1 })
  a.pair.send({ kind: 'ride', round: 1, reason: 'finish' })
  assert.equal(a.sent.length, 2)
  host.onmessage({ data: JSON.stringify(a.sent.at(-1)[1]) })
  assert.equal(b.events.at(-1), 'ride')
  a.pair.close()
  guest.onmessage({ data: 'paired' })
  assert.equal(a.pair.open, false)
  assert.equal(guest.readyState, 3)
})
test('leaving a connecting room cancels the pending relay', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const a = pairing(t)
  a.pair.close()
  t.mock.timers.tick(21000)
  assert.deepEqual(a.events, [])
  assert.equal(a.sockets.length, 0)
})
test('the relay accepts game packets only, and checks the game origin before allocating a room', async () => {
  const ride = { kind: 'ride', round: 1, values: snapshot(grid(true)), reason: '' }
  for (const packet of [
    ride,
    { kind: 'select' },
    { kind: 'ready', round: 0 },
    { kind: 'ping', at: 0, round: 1 },
    { kind: 'start', wait: 3050, round: 1 },
  ])
    assert.ok(validPacket(JSON.stringify(packet)))
  for (const packet of [
    null,
    '{',
    'a'.repeat(513),
    JSON.stringify({ ...ride, values: ['x'] }),
    JSON.stringify({ ...ride, extra: 'info' }),
    JSON.stringify({ kind: 'chat', round: 0 }),
  ])
    assert.equal(validPacket(packet), false)
  const req = new Request('https://example.com/v1/' + 'a'.repeat(32) + '/host', {
    headers: { Upgrade: 'websocket', Origin: 'https://other.example' },
  })
  assert.equal((await worker.fetch(req, { GAME_ORIGIN: 'https://gavi.github.io' })).status, 403)
})
test('the relay keeps a race alive after a stalled network and still stops a flood', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  globalThis.WebSocket ??= { OPEN: 1 }
  const packet = JSON.stringify({ kind: 'ride', round: 1, values: snapshot(grid(true)), reason: '' })
  const room = () => {
    const socket = () => ({
      readyState: 1,
      got: 0,
      send() {
        this.got++
      },
      close() {
        this.readyState = 3
      },
      serializeAttachment(value) {
        this.saved = structuredClone(value)
      },
      deserializeAttachment() {
        return this.saved ?? null
      },
    })
    const [a, b] = [socket(), socket()]
    return { a, b, relay: new RaceRoom({ getWebSockets: () => [a, b] }) }
  }
  const stalled = room()
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(48)
    stalled.relay.webSocketMessage(stalled.a, packet)
  }
  t.mock.timers.tick(5000)
  for (let i = 0; i < 105; i++) stalled.relay.webSocketMessage(stalled.a, packet)
  assert.equal(stalled.a.readyState, 1)
  assert.equal(stalled.b.got, 165)
  const flood = room()
  for (let i = 0; i < 1000 && flood.a.readyState === 1; i++) flood.relay.webSocketMessage(flood.a, packet)
  assert.equal(flood.a.readyState, 3)
  assert.ok(flood.b.got <= 360)
})
test('each address has its own allowance for joining the relay', async () => {
  const keys = []
  const env = {
    GAME_ORIGIN: 'https://gavi.github.io',
    HANDSHAKES: { limit: async ({ key }) => (keys.push(key), { success: false }) },
  }
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    const req = new Request('https://example.com/v1/' + 'a'.repeat(32) + '/host', {
      headers: { Upgrade: 'websocket', Origin: env.GAME_ORIGIN, 'CF-Connecting-IP': ip },
    })
    assert.equal((await worker.fetch(req, env)).status, 429)
  }
  assert.deepEqual(keys, ['192.0.2.1', '192.0.2.2'])
})
