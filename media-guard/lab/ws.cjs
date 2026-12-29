'use strict'
// Minimal loopback WebSocket stub for the Responses client. No compression or body logs.
const { createHash } = require('node:crypto')
const limit = 85_000_000

function attach(server, route, onMessage) {
  const sockets = new Set()
  let connection = 0
  server.on('upgrade', (req, socket, head) => {
    const key = req.headers['sec-websocket-key']
    if (req.url !== route + '/responses' || req.headers.upgrade !== 'websocket' || !key ||
        socket.remoteAddress !== '127.0.0.1') {
      return socket.destroy()
    }
    const id = ++connection
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n')

    function send(event, op = 1) {
      const buf = Buffer.isBuffer(event) ? event : Buffer.from(JSON.stringify(event))
      if (buf.length >= 65536) throw Error('Excess mock response size')
      const header = buf.length < 126 ? [128 + op, buf.length] : [128 + op, 126, buf.length >>> 8, buf.length & 255]
      socket.write(Buffer.concat([Buffer.from(header), buf]))
    }

    let hold = Buffer.alloc(0), frame = null, position = 0, fragments = [], size = 0
    function receive(chunk) {
      if (hold.length) {
        chunk = Buffer.concat([hold, chunk])
        hold = Buffer.alloc(0)
      }
      let i = 0
      while (i < chunk.length) {
        if (!frame) {
          const b0 = chunk[i], b1 = chunk[i + 1]
          const len = b1 & 127
          const extra = len === 126 ? 2 : len === 127 ? 8 : 0
          const n = 2 + extra + 4
          if (chunk.length - i < n) {
            hold = chunk.subarray(i)
            return
          }
          const bytes = extra === 8 ? Number(chunk.readBigUInt64BE(i + 2))
            : extra === 2 ? chunk.readUInt16BE(i + 2) : len
          const op = b0 & 15, done = !!(b0 & 128)
          if ((b0 & 112) || !(b1 & 128) || bytes > limit - size ||
              (op >= 8 && (!done || bytes > 125))) return socket.destroy()
          frame = { op, done, mask: Buffer.from(chunk.subarray(i + n - 4, i + n)), payload: Buffer.allocUnsafe(bytes) }
          i += n
          position = 0
        }
        const { op, done, mask, payload } = frame
        const end = Math.min(payload.length, position + chunk.length - i)
        for (; position < end; position++) payload[position] = chunk[i++] ^ mask[position & 3]
        if (position !== payload.length) return
        frame = null
        if (op === 8) {
          send(payload, 8)
          socket.end()
          return
        }
        if (op === 9) {
          send(payload, 10)
          continue
        }
        if (op === 10) continue
        if (![0, 1, 2].includes(op) || (fragments.length > 0) !== (op === 0) ||
            fragments.length >= 65536) return socket.destroy()
        fragments.push(payload)
        size += payload.length
        if (done) {
          const body = (fragments.length === 1 ? payload : Buffer.concat(fragments)).toString('utf8')
          onMessage(JSON.parse(body), size, send, id)
          fragments = []
          size = 0
        }
      }
    }
    function read(chunk) {
      try { receive(chunk) } catch { socket.destroy() }
    }
    socket.on('data', read)
    if (head.length) read(head)
  })
  return () => { for (const socket of sockets) socket.destroy() }
}

module.exports = { attach }
