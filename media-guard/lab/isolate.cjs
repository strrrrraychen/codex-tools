'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function makeIsolatedRun() {
  const base = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(base, 'codex-guard-synthetic-'))
  const original = fs.lstatSync(root, { bigint: true })
  let removed = false

  function cleanup() {
    if (removed) return
    const now = fs.lstatSync(root, { bigint: true })
    if (path.dirname(root) !== base || !/^codex-guard-synthetic-[a-z0-9]{6}$/i.test(path.basename(root)) ||
        !now.isDirectory() || now.isSymbolicLink() || now.dev !== original.dev || now.ino !== original.ino) {
      throw Error('Temporary directory changed, refusing cleanup')
    }
    fs.rmSync(root, { recursive: true, maxRetries: 5 })
    removed = true
  }

  try {
    const home = path.join(root, 'home')
    const cwd = path.join(root, 'work')
    for (const dir of [home, cwd, path.join(cwd, '.git')]) fs.mkdirSync(dir)
    // Allow-list runtime essentials. Never forward API keys, shell init flags or user configs.
    const env = {}
    for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'PATH', 'PATHEXT',
      'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'OS']) {
      if (process.env[key]) env[key] = process.env[key]
    }
    const proxy = 'http://127.0.0.1:1'
    const local = '127.0.0.1,localhost,::1'
    Object.assign(env, {
      TMP: root, TEMP: root, TMPDIR: root,
      HOME: home, USERPROFILE: home, CODEX_HOME: home, APPDATA: home, LOCALAPPDATA: home,
      PROGRAMDATA: home, ALLUSERSPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
      XDG_DATA_HOME: home, XDG_STATE_HOME: home, GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: local,
      http_proxy: proxy, https_proxy: proxy, all_proxy: proxy, no_proxy: local,
      OTEL_SDK_DISABLED: 'true'
    })
    return { root, home, cwd, opts: { cwd, env, windowsHide: true }, cleanup }
  } catch (error) {
    cleanup()
    throw error
  }
}

module.exports = { makeIsolatedRun }
