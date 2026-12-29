'use strict'
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { makeIsolatedRun } = require('./isolate.cjs')
const { boot } = require('./client.cjs')
const { attach } = require('./ws.cjs')

// 16 kHz mono, 16-bit PCM. A one-sample marker distinguishes each clip.
function generate(cwd, i, seconds) {
  const file = path.join(cwd, i + '.wav')
  const n = 16000 * 2 * seconds
  const b = Buffer.alloc(44 + n)
  for (const [j, x] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) b.write(x, j)
  for (const [j, x] of [[4, n + 36], [16, 16], [24, 16000], [28, 32000], [40, n]]) b.writeUInt32LE(x, j)
  for (const [j, x] of [[20, 1], [22, 1], [32, 2], [34, 16], [44, i + 1]]) b.writeUInt16LE(x, j)
  fs.writeFileSync(file, b)
  return { type: 'localAudio', path: file }
}

function mp3(opts) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'anullsrc=r=24000:cl=mono', '-t', '60', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], { ...opts, timeout: 15000 })
  if (r.status !== 0 || !r.stdout.length) throw Error('Synthetic MP3 unavailable. Check ffmpeg on PATH.')
  return 'data:audio/mpeg;base64,' + r.stdout.toString('base64')
}

function clipIndex(a) {
  const url = a.audio_url || a.audio || a.input_audio?.data
  if (typeof url !== 'string') return null
  const k = url.startsWith('data:') ? url.indexOf(',') + 1 : 0
  const wav = Buffer.from(url.slice(k, k + 80), 'base64')
  return wav.length >= 46 && wav.toString('ascii', 0, 4) === 'RIFF' ? wav.readUInt16LE(44) - 1 : null
}

function simulate(summary, tool) {
  let nextResponse = 0
  return (x, size, send, conn) => {
    if (x.type !== 'response.create') return
    const id = 'resp_ws_' + (++nextResponse)
    send({ type: 'response.created', response: { id, status: 'in_progress', output: [] } })
    const output = []
    if (x.generate === false) {
      summary.events.push({ prewarm: conn, bytes: size })
    } else {
      const audio = x.input.flatMap(i => i.content || i.output || []).filter(p => p.type === 'input_audio')
      const request = summary.requests.push({
        conn, bytes: size, audio: audio.length, prev: !!x.previous_response_id, clips: audio.map(clipIndex)
      })
      summary.events.push({ request })
      const item = tool && request <= 3
        ? { type: 'function_call', id: 'fc_' + id, call_id: 'call_' + request, name: 'synthetic_clip',
            arguments: '{}', status: 'completed' }
        : { type: 'message', id: 'msg_' + id, status: 'completed', role: 'assistant',
            content: [{ type: 'output_text', text: 'OK', annotations: [] }] }
      output.push(item)
      send({ type: 'response.output_item.done', output_index: 0, item })
    }
    send({ type: 'response.completed', response: { id, status: 'completed', output,
      usage: { input_tokens: 25, output_tokens: 1, total_tokens: 26 } } })
  }
}

async function run(mode) {
  const tool = mode.endsWith('-tool')
  const summary = { mode, requests: [], events: [], turns: [] }
  const route = '/' + randomUUID() + '/v1'
  const server = http.createServer((req, res) => {
    summary.events.push({ unexpectedHttp: true })
    res.writeHead(400)
    res.end('{}')
  })
  const closeSockets = attach(server, route, simulate(summary, tool))
  const iso = makeIsolatedRun()
  const { home, cwd, opts } = iso
  let child
  try {
    const toolAudio = tool ? mp3(opts) : undefined
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + route
    const config = path.join(home, 'config.toml')
    opts.env.OPENAI_API_KEY = 'dummy-loopback-only'
    opts.env.OPENAI_BASE_URL = url
    fs.writeFileSync(config, [
      'model_provider = "openai"', 'openai_base_url = "' + url + '"',
      'cli_auth_credentials_store = "file"', 'check_for_update_on_startup = false', 'web_search = "disabled"',
      'project_doc_max_bytes = 0', '[features]', 'hooks = true', 'apps = false', '[analytics]', 'enabled = false',
      '[otel]', 'exporter = "none"', '[projects.' + JSON.stringify(cwd) + ']', 'trust_level = "trusted"', ''
    ].join('\n'))
    fs.copyFileSync(path.join(__dirname, 'probe.cjs'), path.join(cwd, 'probe.cjs'))
    if (mode.startsWith('guard')) {
      fs.copyFileSync(path.join(__dirname, '..', 'guard.cjs'), path.join(cwd, 'guard.cjs'))
    }
    const cmd = 'node ./probe.cjs ' + mode
    const hooksFile = path.join(home, 'hooks.json')
    const names = ['UserPromptSubmit', 'PreCompact', 'PreModelRequest', 'PostCompact']
    const hooks = Object.fromEntries(names.map(k => [k, [{ hooks: [{ type: 'command', command: cmd, timeout: 12 }] }]]))
    fs.writeFileSync(hooksFile, JSON.stringify({ hooks }))
    async function list() {
      child = boot(opts, summary, toolAudio)
      await child.init()
      const { data: [x] } = await child.rpc('hooks/list', { cwds: [cwd] })
      if (x.hooks.length !== names.length || x.hooks.some(h => h.command !== cmd ||
          path.resolve(h.sourcePath) !== hooksFile)) throw Error('Unexpected hook list, refused')
      return x.hooks
    }
    const hs = await list()
    await child.stop()
    child = null
    for (const h of hs) {
      fs.appendFileSync(config, '\n[hooks.state.' + JSON.stringify(h.key) + ']\ntrusted_hash = ' +
        JSON.stringify(h.currentHash) + '\n')
    }
    const verified = await list()
    if (verified.some(h => h.trustStatus !== 'trusted')) throw Error('Could not verify temporary hook trust')
    summary.trusted = verified.length
    // Some clients silently remove audio for unknown model names. Use local catalog metadata.
    let model = 'synthetic-text'
    if (mode !== 'submit') {
      const { data } = await child.rpc('model/list', { includeHidden: true })
      model = data.find(entry => entry.inputModalities?.includes('audio'))?.model
      if (!model) throw Error('This client has no local audio-capable model profile')
    }
    const dynamicTools = tool ? [{ type: 'function', name: 'synthetic_clip', description: 'Synthetic silence',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false } }] : undefined
    const { thread: { id: threadId } } = await child.rpc('thread/start', {
      model, modelProvider: 'openai', cwd, dynamicTools, approvalPolicy: 'never', sandbox: 'read-only',
      baseInstructions: 'Offline synthetic test. Reply OK only.', ephemeral: false
    })
    async function turn(input) {
      const [{ turn }] = await Promise.all([
        child.rpc('wait', null, 'turn/completed'),
        child.rpc('turn/start', { threadId, input })
      ])
      summary.turns.push({ status: turn.status, requests: summary.requests.length })
    }
    const msg = text => ({ type: 'text', text, text_elements: [] })
    if (tool) {
      await turn([msg('OK')])
    } else if (mode === 'submit') {
      await turn([msg('BLOCK')])
      await turn([msg('OK')])
    } else if (mode === 'guard-short') {
      await turn([generate(cwd, 0, 1)])
      await turn([msg('OK')])
    } else if (mode === 'tiny') {
      await turn([msg('OK'), generate(cwd, 0, 1)])
    } else {
      const seed = mode === 'small' ? 20 : 23
      await turn(Array.from({ length: seed }, (_, i) => generate(cwd, i, 60)))
      if (summary.requests.length === 1) {
        await turn([generate(cwd, seed, 60)])
        if (mode === 'guard') await turn([msg('OK')])
      }
    }
    if (!summary.requests.length) throw Error('No generating request reached the mock')
    if (mode !== 'submit' && !summary.requests.some(r => r.audio)) throw Error('The mock received no audio')
  } finally {
    try {
      if (child) await child.stop()
      closeSockets()
      server.closeAllConnections()
      server.close()
      const log = path.join(home, 'probe.ndjson')
      if (fs.existsSync(log)) {
        summary.snapshots = fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
      }
    } finally {
      iso.cleanup()
    }
    console.log(JSON.stringify(summary))
  }
}

const modes = ['submit', 'tiny', 'control', 'small', 'compact', 'guard', 'guard-short', 'control-tool', 'guard-tool']
const [mode, ...args] = process.argv.slice(2)
if (!modes.includes(mode) || args.length) {
  console.error('Choose one mode: ' + modes.join(', '))
  process.exitCode = 1
} else {
  run(mode).catch(e => {
    console.error(e.code ?? e.message.slice(0, 180))
    process.exitCode = 1
  })
}
