// The guest picks one path. Its first ordered message commits the host to
// that same path, even when both transports become ready in the same frame.
export const relayOrigin = 'wss://fall-line-relay.objectgraph.workers.dev'
export class Pair {
  open = false
  closed = false
  constructor(direct, host, events, origin = relayOrigin, Socket = globalThis.WebSocket) {
    this.direct = direct
    this.events = events
    const id = direct.metadata?.relay
    const relay = origin && /^[a-f0-9]{32}$/.test(id) && Socket
    const choose = (path) => {
      if (this.closed || this.open) return
      this.path = path
      this.open = true
      clearTimeout(this.delay)
      if (!host && relay) this.send({ kind: 'select' })
      if (path === direct) this.socket?.close()
      else direct.close()
      events.open(path !== direct)
    }
    const receive = (path, data) => {
      if (this.closed) return
      if (!this.open && host && data?.kind === 'select') choose(path)
      else if (this.path === path) events.data(data)
    }
    const lost = (path) => {
      if (this.closed) return
      if (this.open) {
        if (path === this.path) events.lost()
        return
      }
      if (path === direct) {
        this.directFailed = true
        if (relay && !this.socketFailed) {
          offerRelay()
          return
        }
      } else {
        this.socketFailed = true
        if (!this.directFailed) return
      }
      events.lost()
    }
    const offerRelay = () => {
      if (this.closed || this.open || this.socket) return
      events.retry()
      try {
        const socket = (this.socket = new Socket(origin + '/v1/' + id + (host ? '/host' : '/guest')))
        socket.onmessage = ({ data }) => {
          if (data === 'paired') {
            if (!host) choose(socket)
            return
          }
          if (typeof data !== 'string' || data.length > 512) return
          let packet
          try {
            packet = JSON.parse(data)
          } catch {
            return
          }
          receive(socket, packet)
        }
        socket.onclose = () => lost(socket)
        socket.onerror = () => socket.close()
      } catch {
        lost(null)
      }
    }
    direct.on('open', () => {
      if (!host || !relay) choose(direct)
    })
    direct.on('data', (data) => receive(direct, data))
    direct.on('close', () => lost(direct))
    direct.on('error', () => lost(direct))
    if (relay) this.delay = setTimeout(offerRelay, 4500)
  }
  send(data) {
    if (!this.open) return
    if (this.path === this.direct) this.direct.send(data)
    else if (this.socket.readyState === 1) {
      if (data.kind === 'ride' && !data.reason && this.socket.bufferedAmount > 2048) return
      this.socket.send(JSON.stringify(data))
    }
  }
  close() {
    this.closed = true
    this.open = false
    clearTimeout(this.delay)
    this.socket?.close()
    this.direct.close()
  }
}
