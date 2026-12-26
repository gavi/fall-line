import pkg from '../package.json' with { type: 'json' }
import { clamp, mix } from './mesh.js'
import { length } from './road.js'
import { Ride } from './ride.js'
import { Pair, relayOrigin } from './pair.js'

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
// Render on the shared race clock. A small window absorbs bursts of
// packets. Project the position briefly so riders beside one another do
// not appear a board length behind on each other's screens. Only the
// displayed pose uses this estimate. Results always use received samples.
export function rivalPose(history, now) {
  const t = now - 0.08
  let index = 1
  while (index < history.length - 1 && history[index].time < t) index++
  const a = history[index - 1],
    b = history[index]
  if (!b || b.time <= a.time) return b || a
  const pose = interpolate(a, b, t)
  const elapsed = clamp(now - pose.time, 0, 0.12)
  const dt = b.time - a.time
  pose.s = Math.min(length, pose.s + elapsed * clamp((b.s - a.s) / dt, 0, 50))
  pose.x = clamp(pose.x + elapsed * clamp((b.x - a.x) / dt, -18, 18), -6, 6)
  return pose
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
    this.page = page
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
    $('shareRace').onclick = () => this.share()
    $('joinInvite').onclick = () => this.connect(false)
    $('retryRace').onclick = () => this.connect(this.host, this.code)
    $('changeRoom').onclick = () => {
      this.leave()
      this.lobby()
    }
    $('leaveRace').onclick = () => this.leave()
    this.panel.oncancel = (e) => {
      e.preventDefault()
      this.leave()
    }
    page.addEventListener('pagehide', () => {
      if (this.active) this.clear()
    })
    page.addEventListener('pageshow', (e) => {
      if (e.persisted && !this.active) this.restore()
    })
    page.addEventListener('hashchange', () => {
      if (!this.active || this.phase === 'lobby') this.restore()
    })
    page.document?.addEventListener('visibilitychange', () => {
      if (!this.active) return
      if (page.document.hidden) {
        // Don't start a countdown while someone is sending the invite.
        if (this.mine && !this.theirs && ['paired', 'result'].includes(this.phase)) {
          this.mine = false
          this.send({ kind: 'unready' })
          this.readyButton()
        }
        return
      }
      if (this.phase === 'waiting' && !this.link && this.peer?.disconnected)
        this.error('Your phone paused the connection. Reopen this room with the same invite.')
      if (this.link?.open) {
        this.heard = performance.now()
        this.send({ kind: 'ping' })
      }
    })
    this.restore()
  }
  restore() {
    const hash = this.page.location.hash
    const invite = hash.startsWith('#race=') && roomCode(hash)
    if (invite) return this.lobby(invite)
    const saved = this.page.history?.state?.fallLine
    if (saved && saved.expires > Date.now() && roomCode(saved.code)) {
      this.code = saved.code
      this.host = saved.host
      this.recovery(
        this.host
          ? 'Reopen this room to keep using the invite you shared.'
          : 'Rejoin with your previous room code.',
      )
    }
  }
  rememberRoom() {
    // Only this tab's history entry can offer to reopen the room on reload.
    // No automatic network activity on a restored page or a pasted link.
    try {
      this.page.history.replaceState(
        { fallLine: { host: this.host, code: this.code, expires: Date.now() + 1800000 } },
        '',
      )
    } catch {}
  }
  get formattedCode() {
    return this.code.slice(0, 4) + '-' + this.code.slice(4)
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
    $('steeringDrawer').hidden = name !== 'pairedRace' || $('tiltOptions').hidden
    $('roomRole').textContent =
      name === 'chooseRace'
        ? '2 riders'
        : name === 'inviteRace'
          ? 'Hosting · 1 of 2'
          : 'Room ' + this.formattedCode
    $('raceHeading').textContent = title
    $('raceNote').textContent = hint
    for (const section of ['chooseRace', 'directRace', 'inviteRace', 'pairedRace', 'recoverRace'])
      $(section).hidden = name !== section
    $('networkNote').hidden = !['chooseRace', 'directRace', 'recoverRace'].includes(name)
    $('backRace').textContent = this.phase === 'lobby' ? 'Back to start' : 'Leave room'
    if (!this.panel.open) this.panel.showModal()
    this.panel.scrollTop = 0
    $('raceHeading').focus({ preventScroll: true })
  }
  lobby(code = '') {
    this.phase = 'lobby'
    this.code = code
    this.$('joinCode').value = code
    this.view(
      code ? 'directRace' : 'chooseRace',
      code ? 'You’re invited' : 'Race a friend',
      code
        ? 'Tap Join race, then stay here. The countdown starts when you both tap Ready.'
        : 'Create a room and invite one friend. Finish first or stay on the road when they crash.',
    )
  }
  recovery(message) {
    this.phase = 'lobby'
    this.$('retryRace').textContent = this.host ? 'Reopen room' : 'Rejoin race'
    this.view('recoverRace', this.host ? 'Room paused' : 'Race disconnected', message)
  }
  async share() {
    const id = this.session
    try {
      await this.page.navigator.share({
        title: 'Fall Line',
        text: 'Race me down Pacific Ridge 🛹',
        url: this.$('raceLink').value,
      })
      if (id === this.session && this.phase === 'waiting')
        this.$('raceNote').textContent =
          'Stay here while your friend joins. You’ll both tap Ready before the race starts.'
    } catch (e) {
      if (e.name !== 'AbortError' && id === this.session && this.phase === 'waiting')
        this.$('raceNote').textContent = 'Use Copy invite link, send it to your friend, then return here.'
    }
  }
  async copy() {
    const $ = this.$
    try {
      await this.page.navigator.clipboard.writeText($('raceLink').value)
      if (this.phase !== 'waiting') return
      $('copyRace').textContent = 'Link copied ✓'
      $('raceNote').textContent =
        'Send the link to your friend, then return to this screen. Keep this tab open.'
    } catch {
      if (this.phase !== 'waiting') return
      $('raceLink').hidden = false
      $('raceLink').focus()
      $('raceLink').select()
      $('copyRace').textContent = 'Select and copy the link'
    }
  }
  async connect(host, existing = null, retries = 0) {
    const $ = this.$
    if (this.phase !== 'lobby') return
    const code = existing || (host ? newCode() : roomCode($('joinCode').value))
    if (!code) {
      $('raceNote').textContent = 'Enter an eight-character room code or paste the invite link.'
      return
    }
    this.host = host
    this.code = code
    this.rememberRoom()
    this.phase = 'connecting'
    const id = ++this.session
    const fail = (reason) => {
      if (id === this.session) this.error(reason)
    }
    if (!retries)
      this.view('', host ? 'Creating room…' : 'Joining room…', 'Keep this screen open while we connect.')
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
        // The TURN hosts in the PeerJS defaults have been retired.
        config: {
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }],
        },
      }))
      peer.on('call', (call) => call.close())
      peer.on('error', (err) => {
        if (id !== this.session || this.link?.open) return
        if (this.link && ['webrtc', 'network', 'socket-closed', 'socket-error'].includes(err.type)) return
        if (!host && err.type === 'peer-unavailable' && retries < 4) {
          // The host may still be in Messages. Retry the same trusted invite.
          this.session++
          clearTimeout(this.timeout)
          this.link?.close()
          this.link = this.peer = null
          peer.destroy()
          this.view(
            '',
            'Waiting for host',
            'Ask your friend to return to the room. Stay here and we’ll retry automatically.',
          )
          this.timeout = setTimeout(() => {
            this.phase = 'lobby'
            this.connect(false, code, retries + 1)
          }, 3000)
          return
        }
        fail(
          err.type === 'peer-unavailable'
            ? 'Check the code and ask your friend to reopen their room. Then tap Rejoin race.'
            : err.type === 'unavailable-id'
              ? 'This room is already open. Return to the original tab or use a different room.'
              : 'Check your connection, then try the same room again.',
        )
      })
      peer.on('disconnected', () => {
        if (!this.link) fail('The connection was interrupted. You can use the same room code again.')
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
            peer.connect(prefix + code, {
              label: 'fall-line',
              reliable: true,
              serialization: 'json',
              metadata: relayOrigin ? { relay: crypto.randomUUID().replaceAll('-', '') } : {},
            }),
            id,
          )
          return
        }
        clearTimeout(this.timeout)
        this.phase = 'waiting'
        this.invite()
      })
    } catch {
      fail('This browser could not open a peer connection. Try the live game in Safari or Chrome.')
    }
  }
  invite() {
    const $ = this.$
    const loc = this.page.location
    const site = loc.protocol === 'file:' ? 'https://gavi.github.io/fall-line/' : loc.origin + loc.pathname
    $('waitStatus').textContent = 'Waiting for your friend'
    $('roomCode').textContent = this.formattedCode
    const share = typeof this.page.navigator.share === 'function'
    $('raceLink').value = site + '?v=' + pkg.version + '#race=' + this.code
    $('raceLink').hidden = true
    $('shareRace').hidden = !share
    $('copyRace').className = share ? 'secondary' : 'primary'
    $('copyRace').textContent = 'Copy invite link'
    this.view(
      'inviteRace',
      'Invite a friend',
      'Send the invite, then come back here. Keep this room open while your friend joins.',
    )
  }
  bind(direct, id) {
    const current = () => id === this.session && this.link === pair
    const progress = (title, message) => {
      if (this.host) {
        this.$('waitStatus').textContent = title
        this.$('raceNote').textContent = message
      } else this.view('', title, message)
    }
    const lost = () => {
      if (!current()) return
      if (pair.open) return this.error('The other rider left or the connection dropped.')
      clearTimeout(this.timeout)
      this.link = null
      pair.close()
      if (this.host && this.peer?.open) {
        this.invite()
        this.$('raceNote').textContent =
          'Your room is still open. Ask your friend to tap Rejoin race with the same invite.'
      } else {
        this.error(
          this.host
            ? 'Reopen this room with the same invite.'
            : 'The connection timed out. Check that both games are open, then tap Rejoin race.',
        )
      }
    }
    clearTimeout(this.timeout)
    if (this.host) progress('Connecting riders…', 'Your friend found the room. Keep both games open.')
    const pair = (this.link = new Pair(direct, this.host, {
      lost,
      retry: () =>
        progress('Trying the relay…', 'Stay here. We’re connecting both riders through Cloudflare.'),
      data: (data) => {
        if (current()) this.receive(data)
      },
      open: (relayed) => {
        if (!current()) return
        clearTimeout(this.timeout)
        this.phase = 'paired'
        this.round = 0
        this.mine = this.theirs = false
        this.view('pairedRace', 'Both riders are here', '')
        if (relayed) this.$('roomRole').textContent = 'Relay · ' + this.formattedCode
        this.readyButton()
        this.heard = performance.now()
        this.heartbeat = setInterval(() => {
          if (!this.riding && this.page.document?.hidden) return
          if (performance.now() - this.heard > (this.riding ? 15000 : 45000)) lost()
          else this.send({ kind: 'ping', at: performance.now() })
        }, 2500)
      },
    }))
    this.timeout = setTimeout(() => {
      if (!pair.open) lost()
    }, 20000)
  }
  send(data) {
    if (this.link?.open) this.link.send({ ...data, round: this.round })
  }
  readyButton() {
    const btn = this.$('raceReady')
    btn.disabled = this.mine
    btn.textContent = this.mine ? 'Waiting for your friend…' : this.round ? 'Rematch' : 'Ready to race'
    for (const [id, ready] of [
      ['yourReady', this.mine],
      ['rivalReady', this.theirs],
    ]) {
      const el = this.$(id)
      el.textContent = ready ? 'Ready ✓' : 'Connected'
      el.className = ready ? 'ready' : ''
    }
    if (this.phase === 'paired') {
      if (this.mine)
        this.$('raceNote').textContent =
          'You’re ready. Stay here. The countdown will start as soon as your friend taps Ready.'
      else if (this.theirs)
        this.$('raceNote').textContent = 'Your friend is ready. Tap below to start the countdown.'
      else
        this.$('raceNote').textContent =
          'You’re in white. Your friend is in orange. Tap Ready and stay here for the countdown.'
    }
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
    if (data.kind === 'unready' && ['paired', 'sync', 'result', 'ending'].includes(this.phase)) {
      if (this.phase === 'sync') this.phase = this.round ? 'result' : 'paired'
      this.theirs = false
      this.readyButton()
      return
    }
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
      if (sample.time === this.latest.time) this.history.pop()
      this.history.push(sample)
      if (this.history.length > 8) this.history.shift()
      this.latest = sample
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
    this.localResult = this.remoteResult = null
    // Swap starting lanes for each rematch.
    const inside = this.round % 2 === 1 ? this.host : !this.host
    this.latest = grid(!inside)
    this.opponent = this.latest
    this.$('gap').textContent = 'Side by side'
    this.history = [this.latest]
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
    if (!$('countdown').hidden) {
      const message = remaining > 0 ? String(Math.min(3, Math.ceil(remaining / 1000))) : 'Go!'
      if ($('countdown').textContent !== message) $('countdown').textContent = message
      if (remaining < -550) $('countdown').hidden = true
    }
    this.opponent = rivalPose(this.history, Math.max(0, -remaining / 1000))
  }
  update(p, now, reason = '') {
    if (this.phase !== 'running') return
    if (!reason && now - this.sent < 48) return
    this.sent = now
    this.send({ kind: 'ride', values: snapshot(p), reason })
    const gap = Math.round(p.s - this.opponent.s)
    const label = gap === 0 ? 'Side by side' : Math.abs(gap) + ' m ' + (gap > 0 ? 'ahead' : 'behind')
    if (this.$('gap').textContent !== label) this.$('gap').textContent = label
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
    this.link?.close?.()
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
    const loc = this.page.location
    try {
      this.page.history.replaceState(null, '', loc.pathname + loc.search)
    } catch {}
    this.code = ''
    this.$('steeringDrawer').open = false
  }
  error(message) {
    this.clear()
    this.recovery(message)
  }
}
