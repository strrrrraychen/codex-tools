'use strict'
const { spawn } = require('node:child_process')
const readline = require('node:readline')

function boot(opts, summary, toolAudio) {
  const bin = process.platform === 'win32' ? 'codex.exe' : 'codex'
  const child = spawn(bin, ['app-server', '--stdio'], { ...opts, stdio: 'pipe' })
  const pending = new Map()
  let n = 0, closed = false
  const exit = new Promise(resolve => child.once('close', () => {
    closed = true
    fail('Client exited')
    resolve()
  }))
  function fail(message) {
    for (const cb of pending.values()) cb({ error: { code: message } })
    pending.clear()
  }
  child.on('error', () => fail('Could not launch ' + bin))
  child.stdin.on('error', () => fail('Client input closed'))
  child.stderr.resume()

  function send(message) {
    child.stdin.write(JSON.stringify(message) + '\n')
  }
  function rpc(method, params, id = ++n) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(Error('Client unavailable'))
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error('Deadline ' + method))
      }, 30000)
      pending.set(id, m => {
        clearTimeout(timer)
        if (m.error) reject(Error(method + ' failed, code ' + m.error.code))
        else resolve(m.result || m.params)
      })
      if (typeof id === 'number') send({ method, params, id })
    })
  }
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let message
    try { message = JSON.parse(line) } catch { return fail('Invalid client reply') }
    const { method, params } = message
    if (method === 'item/tool/call' && params.tool === 'synthetic_clip' && toolAudio) {
      const count = params.callId === 'call_1' ? 12 : params.callId === 'call_2' ? 11 : 1
      const contentItems = Array.from({ length: count }, () => ({ type: 'inputAudio', audioUrl: toolAudio }))
      send({ id: message.id, result: { success: true, contentItems } })
      summary.events.push({ toolReturned: count })
      return
    }
    const id = message.id ?? method
    if (pending.has(id)) {
      pending.get(id)(message)
      pending.delete(id)
    }
    if (method === 'hook/completed') {
      const run = params.run || params.hook
      summary.events.push({ hook: run?.eventName, status: run?.status, entries: run?.entries?.map(e => e.kind) })
    }
  })
  return {
    rpc,
    async init() {
      await rpc('initialize', {
        clientInfo: { name: 'codex_guard_lab', title: 'Synthetic lab', version: '1.0' },
        capabilities: { experimentalApi: true }
      })
      send({ method: 'initialized' })
    },
    async stop() {
      fail('Client stopping')
      if (closed) return
      child.stdin.end()
      const timer = setTimeout(() => child.kill(), 1500)
      await exit
      clearTimeout(timer)
    }
  }
}

module.exports = { boot }
