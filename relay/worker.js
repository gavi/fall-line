// One short-lived room per failed WebRTC negotiation. The invite code stays
// with the riders and PeerJS. Nothing about a race is stored in a database.
const route = /^\/v1\/([a-f0-9]{32})\/(host|guest)$/
const lifetime = 30 * 60 * 1000
const perSecond = 48,
  burst = 360

export default {
  async fetch(request, env) {
    const match = route.exec(new URL(request.url).pathname)
    if (!match || request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('Fall Line race relay', { status: 404 })
    if (request.headers.get('Origin') !== env.GAME_ORIGIN) return new Response(null, { status: 403 })
    // One busy address must not use up the allowance of every other rider.
    const permit = await env.HANDSHAKES.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })
    if (!permit.success) return new Response(null, { status: 429 })
    return env.ROOMS.getByName(match[1]).fetch(request)
  },
}

const events = ['select', 'ready', 'unready', 'leave', 'ping', 'pong', 'sync', 'echo', 'start', 'ride']
export function validPacket(message) {
  if (typeof message !== 'string' || message.length > 512) return false
  let data
  try {
    data = JSON.parse(message)
  } catch {
    return false
  }
  if (!events.includes(data?.kind)) return false
  if (data.kind === 'select') return Object.keys(data).length === 1
  if (!Number.isSafeInteger(data.round) || data.round < 0) return false
  for (const key of Object.keys(data)) {
    if (key === 'kind' || key === 'round') continue
    if (key === 'at' && ['sync', 'echo', 'ping'].includes(data.kind) && Number.isFinite(data.at)) continue
    if (key === 'wait' && data.kind === 'start' && Number.isFinite(data.wait)) continue
    if (data.kind !== 'ride') return false
    if (key === 'reason' && ['', 'crash', 'finish'].includes(data.reason)) continue
    if (
      key === 'values' &&
      Array.isArray(data.values) &&
      data.values.length === 11 &&
      data.values.every(Number.isFinite)
    )
      continue
    return false
  }
  return data.kind !== 'ride' || data.values !== undefined
}

export class RaceRoom {
  constructor(ctx) {
    this.ctx = ctx
  }
  async fetch(request) {
    const role = new URL(request.url).pathname.split('/').pop()
    const others = this.ctx.getWebSockets()
    if (others.length >= 2 || this.ctx.getWebSockets(role).length) return new Response(null, { status: 409 })
    const [client, socket] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(socket, [role])
    if (others.length === 0) {
      // Only an expiry alarm is persisted. It also releases abandoned sockets.
      await this.ctx.storage.setAlarm(Date.now() + lifetime)
    } else {
      for (const ws of [socket, ...others]) ws.send('paired')
    }
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(ws, message) {
    const now = Date.now()
    // A phone that loses its signal for a few seconds delivers everything it
    // queued at once. Allow that burst while still limiting the average rate.
    const rate = ws.deserializeAttachment() ?? { at: now, left: burst }
    rate.left = Math.min(burst, rate.left + ((now - rate.at) * perSecond) / 1000) - 1
    rate.at = now
    if (rate.left < 0 || !validPacket(message)) {
      this.close(1008, 'Invalid race update')
      return
    }
    ws.serializeAttachment(rate)
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && other.readyState === WebSocket.OPEN) other.send(message)
    }
  }
  webSocketClose(ws) {
    ws.close(1000, 'Rider left')
    this.close(1000, 'Rider left')
  }
  webSocketError() {
    this.close(1011, 'Connection lost')
  }
  alarm() {
    this.close(1000, 'Room expired')
  }
  close(code, reason) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState === WebSocket.OPEN) ws.close(code, reason)
    }
  }
}
