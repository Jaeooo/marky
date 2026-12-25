// Runs a built Muni, Electron or Tauri, off screen on a folder of its own and looks into its
// pages through the browser's debugging port, so one check can compare the two.
const { spawn } = require('node:child_process')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { createServer } = require('node:net')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

const EXE = process.env.MUNI_EXE ?? resolve(__dirname, '../../src-tauri/target/release/muni.exe')
/** What goes before the files, as when Electron runs an app.asar; separated by `|`. */
const ARGS = (process.env.MUNI_ARGS ?? '').split('|').filter(Boolean)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
/** A port that no other check, running at the same time, has. */
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

/** One page, by the debugger's own protocol. */
async function attach(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)))
  const calls = new Map()
  let id = 0
  const logs = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown')
      logs.push(message.params.exceptionDetails.exception?.description ?? 'exception')
    if (message.method === 'Log.entryAdded') logs.push(message.params.entry.text)
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')
      logs.push(message.params.args.map((a) => a.value ?? a.description).join(' '))
    calls.get(message.id)?.(message)
    calls.delete(message.id)
  }
  const call = (method, params = {}) =>
    new Promise((done, fail) => {
      // A page that is not shown may never answer.
      const late = setTimeout(() => fail(new Error(`no answer to ${method}`)), 5000)
      calls.set(++id, ({ result, error }) => {
        clearTimeout(late)
        if (error) fail(new Error(error.message))
        else done(result)
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
  await call('Runtime.enable')
  await call('Log.enable')
  const run = async (code) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', {
      expression: code,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'failed')
    return result.value
  }
  /** Runs until the answer is truthy. */
  const until = async (code, ms = 10000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
      const value = await run(code).catch(() => undefined)
      if (value) return value
    }
    throw new Error(`waited ${ms} ms for: ${code}`)
  }
  const picture = async () =>
    Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')
  const key = async (key, { ctrl, shift, alt, code, vk } = {}) => {
    const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (shift ? 8 : 0)
    const base = {
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: vk ?? key.toUpperCase().charCodeAt(0)
    }
    const text = key.length === 1 && !ctrl && !alt ? { text: key } : {}
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...text })
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  const click = async (selector, { button = 'left', count = 1 } = {}) => {
    const at = await until(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
    )
    for (const type of ['mousePressed', 'mouseReleased'])
      await call('Input.dispatchMouseEvent', { type, ...at, button, clickCount: count })
  }
  return { target, call, run, until, picture, key, click, logs, close: () => socket.close() }
}

/** Starts Muni; `files` open in it, `data` is a folder of saved data to use, `env` more variables. */
async function start({ files = [], data, env = {} } = {}) {
  const folder = data ?? mkdtempSync(join(tmpdir(), 'muni-app-'))
  const own = await freePort()
  const child = spawn(
    EXE,
    [`--user-data-dir=${folder}`, `--remote-debugging-port=${own}`, ...ARGS, ...files],
    {
      env: {
        ...process.env,
        ...env,
        MUNI_TEST: folder,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${own}`
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += part))
  const seen = new Map()
  const pages = async () => {
    const list = await fetch(`http://127.0.0.1:${own}/json`).then(
      (r) => r.json(),
      () => []
    )
    for (const target of list)
      if (
        /^(page|webview)$/.test(target.type) &&
        !target.url.startsWith('data:') &&
        !seen.has(target.id)
      )
        await attach(target).then(
          (one) => seen.set(target.id, one),
          () => {}
        )
    return list.filter((target) => seen.has(target.id)).map((target) => seen.get(target.id))
  }
  /** The page for which `code` is true. */
  const page = async (code, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50))
      for (const one of await pages()) if (await one.run(code).catch(() => false)) return one
    throw new Error(`no page where ${code}\n${output}`)
  }
  return {
    folder,
    pages,
    page,
    bar: () => page('window.marky?.isTabBar'),
    /** A document's page; `code` tells which. */
    doc: (code = 'true') =>
      page(`window.marky && !marky.isTabBar && !marky.isOutputWindow && (${code})`),
    dialogs: () =>
      existsSync(join(folder, 'dialogs.txt'))
        ? readFileSync(join(folder, 'dialogs.txt'), 'utf8')
        : '',
    output: () => output,
    /** Waits for Muni to end by itself. */
    ended: async () => {
      for (const end = Date.now() + 8000; child.exitCode === null; await sleep(50))
        if (Date.now() > end) throw new Error('Muni still runs')
    },
    stop: async ({ keep = Boolean(data) } = {}) => {
      for (const one of seen.values()) one.close()
      if (child.exitCode === null) {
        const gone = new Promise((done) => child.once('exit', done))
        child.kill()
        await gone
      }
      if (keep) return
      for (let i = 0; i < 40; i++)
        try {
          return rmSync(folder, { recursive: true, force: true })
        } catch {
          await sleep(100) // The browser's processes close a moment later.
        }
    }
  }
}

module.exports = { start, sleep, EXE }
