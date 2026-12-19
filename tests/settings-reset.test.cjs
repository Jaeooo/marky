const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { DEFAULT_SETTINGS } = loadTs(resolve('src/shared/settings.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

function setup({ response = 1, saveError, dialogError } = {}) {
  let saved = { ...plain(DEFAULT_SETTINGS), language: 'ko', theme: 'clear', defaultZoom: 1.5 }
  let handler
  const calls = { dialogs: [], saves: [], broadcasts: [] }
  const window = { id: 7, webContents: { mainFrame: {} }, isDestroyed: () => false }
  const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
  const { registerSettingsResetHandler } = loadTs(resolve('src/main/settings-reset.ts'), {
    electron: {
      BrowserWindow: {
        fromWebContents: (sender) => (sender === window.webContents ? window : null)
      },
      ipcMain: { handle: (_channel, callback) => (handler = callback) },
      dialog: {
        showMessageBox: async (owner, options) => {
          calls.dialogs.push({ owner, options })
          if (dialogError) throw dialogError
          return typeof response === 'function' ? response() : { response }
        }
      }
    }
  })
  registerSettingsResetHandler({
    t: (key) => key,
    updateSettings: (next) => {
      calls.saves.push(next)
      if (saveError) throw saveError
      saved = plain(next)
      return saved
    },
    broadcast: (channel, payload) => calls.broadcasts.push({ channel, payload }),
    windowOf: (sender) => (sender === window.webContents ? window : undefined)
  })
  return { handler, event, window, calls, saved: () => saved }
}

test('confirmation restores all defaults through the save path before broadcasting sidebar reset', async () => {
  const s = setup()
  assert.deepEqual(await s.handler(s.event), plain(DEFAULT_SETTINGS))
  assert.deepEqual(s.saved(), plain(DEFAULT_SETTINGS))
  assert.deepEqual(plain(s.calls.saves), [plain(DEFAULT_SETTINGS)])
  assert.deepEqual(s.calls.broadcasts, [{ channel: 'settings:reset', payload: null }])
  const { owner, options } = s.calls.dialogs[0]
  assert.equal(owner, s.window)
  assert.equal(options.defaultId, 0)
  assert.equal(options.cancelId, 0)
  assert.equal(options.buttons[0], 'settings.reset.cancel')
})

test('cancel or closing the requesting window keeps settings and sidebar untouched', async () => {
  for (const closed of [false, true]) {
    const s = setup({ response: closed ? 1 : 0 })
    s.window.isDestroyed = () => closed
    const original = s.saved()
    assert.equal(await s.handler(s.event), null)
    assert.equal(s.saved(), original)
    assert.equal(s.calls.saves.length, 0)
    assert.equal(s.calls.broadcasts.length, 0)
  }
})

test('save failure rejects and does not broadcast reset; the confirmation lock releases', async () => {
  const s = setup({ saveError: new Error('disk full') })
  const original = s.saved()
  await assert.rejects(s.handler(s.event), /disk full/)
  assert.equal(s.saved(), original)
  assert.equal(s.calls.broadcasts.length, 0)
  await assert.rejects(s.handler(s.event), /disk full/)
  assert.equal(s.calls.dialogs.length, 2)
})

test('a dialog failure releases the lock without saving', async () => {
  const s = setup({ dialogError: new Error('dialog failed') })
  await assert.rejects(s.handler(s.event), /dialog failed/)
  await assert.rejects(s.handler(s.event), /dialog failed/)
  assert.equal(s.calls.dialogs.length, 2)
  assert.equal(s.calls.saves.length, 0)
  assert.equal(s.calls.broadcasts.length, 0)
})

test('duplicate requests while confirming do not open a second dialog or apply twice', async () => {
  let answer
  const s = setup({ response: () => new Promise((resolve) => (answer = resolve)) })
  const first = s.handler(s.event)
  assert.equal(await s.handler(s.event), null)
  assert.equal(s.calls.dialogs.length, 1)
  answer({ response: 1 })
  await first
  assert.equal(s.calls.saves.length, 1)
  assert.equal(s.calls.broadcasts.length, 1)
})

test('unknown contents and a child frame cannot request a reset', async () => {
  const s = setup()
  for (const event of [{ sender: {} }, { ...s.event, senderFrame: {} }]) {
    await assert.rejects(s.handler(event), /Invalid settings reset sender/)
  }
  assert.equal(s.calls.dialogs.length, 0)
  assert.equal(s.calls.saves.length, 0)
})
