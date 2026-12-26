import { clamp, mix } from './mesh.js'
import { length } from './road.js'
import { Ride } from './ride.js'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const prefix = 'fall-line-v1-'
export function roomCode(input) {
  const value = input.trim().toUpperCase().split('#RACE=').pop().replace(/[-\s]/g, '')
  return /^[A-HJ-NP-Z2-9]{8}$/.test(value) ? value : ''
}
function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => alphabet[n % 32]).join('')
}

// Only simulate local controls. The other rider is drawn from bounded samples
// and never participates in collision, traffic or local best-time calculations.
const fields = {
  s: [0, length],
  x: [-6, 6],
  v: [0, 40],
  heading: [-1, 1],
  lean: [-2, 2],
  slip: [-1.4, 1.4],
  tuck: [0, 1],
  slide: [0, 1],
  brake: [0, 1],
  hand: [-1, 1],
  time: [0, 3600],
}
const quantize = (value) => Math.round(value * 1000) / 1000
export function snapshot(p) {
  return Object.keys(fields).map((key) => quantize(p[key]))
}
export function unpack(values) {
  if (!Array.isArray(values) || values.length !== Object.keys(fields).length) return null
  const ride = new Ride()
  let i = 0
  for (const [key, [lo, hi]] of Object.entries(fields)) {
    const value = values[i++]
    if (!Number.isFinite(value) || value < lo || value > hi) return null
    ride[key] = value
  }
  ride.hand = ride.hand < 0 ? -1 : 1
  return ride
}
export function interpolate(a, b, t) {
  if (!a || b.time <= a.time) return b
  const frac = clamp((t - a.time) / (b.time - a.time))
  const p = { ...b }
  for (const key of Object.keys(fields)) if (key !== 'hand') p[key] = mix(a[key], b[key], frac)
  return p
}
export function outcome(mine, theirs) {
  if (!mine && !theirs) return null
  if (mine?.reason === theirs?.reason) {
    const delta = mine.time - theirs.time
    if (Math.abs(delta) < 1 / 120) return 'Draw'
    const won = mine.reason === 'finish' ? delta < 0 : delta > 0
    return won ? 'You win' : 'You lose'
  }
  return mine?.reason === 'finish' || theirs?.reason === 'crash' ? 'You win' : 'You lose'
}
export function grid(inside) {
  return Object.assign(new Ride(), { x: inside ? 0.6 : 2.2 })
}

export class Race {
  phase = 'solo'
  session = 0
  round = 0
  constructor($, game, page = window) {
    this.$ = $
    this.game = game
    this.panel = $('racePanel')
    $('versus').onclick = () => this.lobby()
    $('createRoom').onclick = () => this.connect(true)
    $('joinRoom').onclick = () => this.connect(false)
    $('joinCode').onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        this.connect(false)
      }
    }
    $('closeRace').onclick = () => this.leave()
    $('backRace').onclick = () => this.leave()
    $('raceReady').onclick = () => this.ready()
    $('copyRace').onclick = () => this.copy()
    $('leaveRace').onclick = () => this.leave()
    this.panel.oncancel = (e) => {
      e.preventDefault()
      this.leave()
    }
    page.addEventListener('pagehide', () => this.leave())
    const hash = page.location.hash
    const invite = hash.startsWith('#race=') && roomCode(hash)
    if (invite) this.lobby(invite)
  }
  get active() {
    return this.phase !== 'solo'
  }
  get riding() {
    return this.phase === 'running' || this.phase === 'countdown'
  }
  view(name, title, hint) {
    const $ = this.$
    $('raceTilt').append($('tiltOptions'))
    $('raceHeading').textContent = title
    $('raceNote').textContent = hint
    for (const section of ['chooseRace', 'inviteRace', 'pairedRace']) $(section).hidden = name !== section
    $('backRace').textContent = this.phase === 'lobby' ? 'Back to start' : 'Leave room'
    if (!this.panel.open) this.panel.showModal()
  }
  lobby(code = '') {
    this.phase = 'lobby'
    this.$('joinCode').value = code
    this.view(
      'chooseRace',
      code ? 'Join a race' : 'Race a friend',
      code
        ? 'Your invite is ready. Join when you’re set.'
        : 'Two riders. One descent. Finish first or stay on the road longer than your rival.',
    )
  }
  async copy() {
    const $ = this.$
    try {
      await navigator.clipboard.writeText($('raceLink').value)
      $('copyRace').textContent = 'Link copied'
    } catch {
      $('raceLink').focus()
      $('raceLink').select()
      $('copyRace').textContent = 'Select and copy the link'
    }
  }
  async connect(host) {
    const $ = this.$
    if (this.phase !== 'lobby') return
    const code = host ? newCode() : roomCode($('joinCode').value)
    if (!code) {
      $('raceNote').textContent = 'Enter an eight-character room code or paste the invite link.'
      return
    }
    this.host = host
    this.phase = 'connecting'
    const id = ++this.session
    const fail = (reason) => {
      if (id === this.session) this.error(reason)
    }
    this.view('', host ? 'Creating room…' : 'Joining room…', 'Connecting the two riders.')
    this.timeout = setTimeout(
      () => fail('Connection timed out. Check the code or try a different network.'),
      18000,
    )
    try {
      const { Peer } = await import('peerjs')
      if (this.session !== id) return
      const peer = (this.peer = new Peer(prefix + (host ? code : crypto.randomUUID()), {
        secure: true,
        debug: 0,
      }))
      peer.on('call', (call) => call.close())
      peer.on('error', (err) => {
        if (this.link?.open) return
        fail(
          err.type === 'peer-unavailable'
            ? 'That room is closed or the code is incorrect.'
            : 'Couldn’t connect. Check your network and try again.',
        )
      })
      peer.on('disconnected', () => {
        if (!this.link?.open) fail('The room disconnected. Try again.')
      })
      peer.on('connection', (link) => {
        if (id !== this.session || !host || this.link || link.label !== 'fall-line') {
          link.close()
          return
        }
        this.bind(link, id)
      })
      peer.on('open', () => {
        if (id !== this.session) return
        if (!host) {
          this.bind(
            peer.connect(prefix + code, { label: 'fall-line', reliable: true, serialization: 'json' }),
            id,
          )
          return
        }
        clearTimeout(this.timeout)
        this.phase = 'waiting'
        const site =
          location.protocol === 'file:'
            ? 'https://gavi.github.io/fall-line/'
            : location.origin + location.pathname
        $('roomCode').textContent = code.slice(0, 4) + '-' + code.slice(4)
        $('raceLink').value = site + '#race=' + code
        $('copyRace').textContent = 'Copy invite link'
        this.view(
          'inviteRace',
          'Waiting for a rider',
          'Share this link or code with one friend. Keep the room open while they join.',
        )
      })
    } catch {
      fail('This browser could not open a peer connection. Try the live game in Safari or Chrome.')
    }
  }
  bind(link, id) {
    this.link = link
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => {
      if (id === this.session) this.error('Could not pair on this network. Try another connection.')
    }, 16000)
    const lost = () => {
      if (id === this.session) this.error('The other rider left or the connection dropped.')
    }
    link.on('close', lost)
    link.on('error', lost)
    link.on('open', () => {
      if (id !== this.session) return
      clearTimeout(this.timeout)
      this.phase = 'paired'
      this.round = 0
      this.mine = this.theirs = false
      this.view(
        'pairedRace',
        'Riders connected',
        'You wear white. Your rival wears orange. Traffic is on and riders can pass through each other.',
      )
      this.readyButton()
      this.heard = performance.now()
      this.heartbeat = setInterval(() => {
        if (performance.now() - this.heard > 15000) lost()
        else this.send({ kind: 'ping', at: performance.now() })
      }, 2500)
    })
    link.on('data', (data) => {
      if (id === this.session) this.receive(data)
    })
  }
  send(data) {
    if (this.link?.open) this.link.send({ ...data, round: this.round })
  }
  readyButton() {
    const btn = this.$('raceReady')
    btn.disabled = this.mine
    btn.textContent = this.mine ? 'Waiting for your rival…' : this.round ? 'Rematch' : 'Ready to race'
    this.$('rivalReady').textContent = this.theirs ? 'Rival ready' : 'Rival connected'
  }
  ready() {
    if (!['paired', 'result'].includes(this.phase) || this.mine) return
    this.game.audio()
    this.mine = true
    this.send({ kind: 'ready' })
    this.readyButton()
    this.tryStart()
  }
  tryStart() {
    if (this.host && this.mine && this.theirs && ['paired', 'result'].includes(this.phase)) {
      this.phase = 'sync'
      this.probe = performance.now()
      this.send({ kind: 'sync', at: this.probe })
    }
  }
  receive(data) {
    if (!data || typeof data !== 'object') return
    const now = (this.heard = performance.now())
    if (data.kind === 'ping') {
      this.send({ kind: 'pong' })
      return
    }
    if (data.kind === 'leave') {
      this.error('The other rider left the race.')
      return
    }
    if (data.round !== this.round) return
    if (data.kind === 'ready' && ['paired', 'result', 'ending'].includes(this.phase)) {
      this.theirs = true
      this.readyButton()
      this.tryStart()
    } else if (data.kind === 'sync' && !this.host && this.mine && this.theirs && Number.isFinite(data.at)) {
      this.send({ kind: 'echo', at: data.at })
    } else if (data.kind === 'echo' && this.host && this.phase === 'sync' && data.at === this.probe) {
      // Relative countdown avoids dependence on the devices' wall clocks.
      this.send({ kind: 'start', wait: 3100 - clamp((now - this.probe) / 2, 0, 600) })
      this.start(now + 3100)
    } else if (
      data.kind === 'start' &&
      !this.host &&
      this.mine &&
      this.theirs &&
      Number.isFinite(data.wait)
    ) {
      this.start(now + clamp(data.wait, 2500, 3100))
    } else if (data.kind === 'ride' && (this.riding || this.phase === 'ending')) {
      const sample = unpack(data.values)
      if (!sample || sample.time < this.latest.time || sample.s < this.latest.s || this.remoteResult) return
      this.older = this.latest
      this.latest = sample
      this.arrived = now
      if (data.reason === 'finish' || data.reason === 'crash') {
        this.remoteResult = { time: sample.time, reason: data.reason }
        this.end()
      }
    }
  }
  start(at) {
    this.mine = this.theirs = false
    this.round++
    this.phase = 'countdown'
    this.startAt = at
    this.sent = -Infinity
    this.older = this.localResult = this.remoteResult = null
    // Swap starting lanes for each rematch.
    const inside = this.round % 2 === 1 ? this.host : !this.host
    this.latest = grid(!inside)
    this.opponent = this.latest
    this.$('gap').textContent = 'Side by side'
    this.arrived = at
    this.panel.close()
    this.$('raceHud').hidden = false
    this.$('countdown').hidden = false
    this.$('countdown').textContent = '3'
    this.game.grid(grid(inside))
  }
  frame(now) {
    if (!this.riding) return
    const remaining = this.startAt - now
    const $ = this.$
    if (this.phase === 'countdown' && remaining <= 0) {
      this.phase = 'running'
      this.game.go(this.startAt)
    }
    $('countdown').textContent = remaining > 0 ? Math.min(3, Math.ceil(remaining / 1000)) : 'Go!'
    $('countdown').hidden = remaining < -550
    const t = this.latest.time - Math.max(0, 65 - (now - this.arrived)) / 1000
    this.opponent = interpolate(this.older, this.latest, t)
  }
  update(p, now, reason = '') {
    if (this.phase !== 'running') return
    if (!reason && now - this.sent < 48) return
    this.sent = now
    this.send({ kind: 'ride', values: snapshot(p), reason })
    const gap = Math.round(p.s - this.latest.s)
    this.$('gap').textContent =
      gap === 0 ? 'Side by side' : Math.abs(gap) + ' m ' + (gap > 0 ? 'ahead' : 'behind')
    if (reason) {
      this.localResult = { time: quantize(p.time), reason }
      this.end()
    }
  }
  end() {
    if (this.phase === 'ending') return
    if (!this.localResult) this.send({ kind: 'ride', values: snapshot(this.game.state()) })
    this.phase = 'ending'
    this.$('countdown').hidden = true
    this.$('raceHud').hidden = true
    this.game.stop()
    this.timeout = setTimeout(
      () => {
        this.phase = 'result'
        this.$('raceHud').hidden = true
        const reason =
          this.localResult?.reason === 'crash'
            ? 'You crashed.'
            : this.remoteResult?.reason === 'crash'
              ? 'Your rival crashed.'
              : 'Finish line.'
        this.view(
          'pairedRace',
          outcome(this.localResult, this.remoteResult),
          reason +
            ' You rode ' +
            Math.round(quantize(this.game.state().s)) +
            ' m. Your rival rode ' +
            Math.round(this.latest.s) +
            ' m.',
        )
        this.readyButton()
      },
      this.localResult?.reason === 'crash' ? 2400 : 950,
    )
  }
  clear() {
    this.session++
    this.phase = 'solo'
    clearTimeout(this.timeout)
    clearInterval(this.heartbeat)
    this.peer?.destroy()
    this.mine = this.theirs = false
    this.peer = this.link = this.opponent = null
    this.$('countdown').hidden = this.$('raceHud').hidden = true
    this.panel.close()
    this.$('parameters').before(this.$('tiltOptions'))
    this.game.home()
  }
  leave() {
    if (!this.active) return
    this.send({ kind: 'leave' })
    this.clear()
    if (location.hash.startsWith('#race='))
      history.replaceState(null, '', location.pathname + location.search)
  }
  error(message) {
    this.clear()
    this.lobby()
    this.$('raceNote').textContent = message
  }
}
