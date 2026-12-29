'use strict'
// Only the copy in the temporary work directory may run as a hook.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.dirname(__dirname)
const home = path.join(root, 'home')
if (!/^codex-guard-synthetic-[a-z0-9]{6}$/i.test(path.basename(root)) ||
    __dirname !== path.join(root, 'work') || process.env.CODEX_HOME !== home) {
  throw Error('The lab probe requires an isolated run')
}
const mode = process.argv[2]
const raw = fs.readFileSync(0, 'utf8')
const input = JSON.parse(raw)
if (input.cwd !== __dirname) throw Error('Unexpected hook working directory')
const event = input.hook_event_name
const snapshot = { event, trigger: input.trigger, promptLength: input.prompt?.length }
const transcript = input.transcript_path
if (transcript) {
  const sessions = path.join(home, 'sessions') + path.sep
  if (!path.resolve(transcript).startsWith(sessions)) throw Error('Unexpected transcript location')
  if (fs.existsSync(transcript)) {
    if (!fs.realpathSync(transcript).startsWith(sessions)) throw Error('Unexpected transcript target')
    snapshot.bytes = fs.statSync(transcript).size
    if (snapshot.bytes > 0 && snapshot.bytes <= 180 * 1024 ** 2) {
      const body = fs.readFileSync(transcript, 'utf8')
      snapshot.audio = (body.match(/"type"\s*:\s*"input_audio"/g) || []).length
      snapshot.compactions = (body.match(/"type"\s*:\s*"compacted"/g) || []).length
      snapshot.endedLine = body.endsWith('\n')
    }
  }
}
if (mode.startsWith('guard') && ['PreCompact', 'PostCompact', 'UserPromptSubmit'].includes(event)) {
  const run = spawnSync(process.execPath, [path.join(__dirname, 'guard.cjs')], {
    input: raw, encoding: 'utf8', timeout: 9000, windowsHide: true, maxBuffer: 16384
  })
  snapshot.exit = run.status
  process.stdout.write(run.stdout || '')
  process.stderr.write(run.stderr || '')
  process.exitCode = run.status ?? 1
} else {
  let result = {}
  if (mode === 'submit' && event === 'UserPromptSubmit' && input.prompt === 'BLOCK') {
    result = { decision: 'block', reason: 'LAB: blocked synthetic submission' }
  }
  if (mode === 'compact' && event === 'PreCompact' && input.trigger === 'auto') {
    result = { continue: false, stopReason: 'LAB: stopped automatic compaction' }
  }
  process.stdout.write(JSON.stringify(result))
}
fs.appendFileSync(path.join(home, 'probe.ndjson'), JSON.stringify(snapshot) + '\n')
