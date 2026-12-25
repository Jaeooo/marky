const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const tick = () => new Promise(setImmediate)

function setup({ save, printReason = '', writeError, password } = {}) {
  const handlers = new Map()
  const listeners = new Map()
  const calls = {
    windows: [],
    reads: [],
    writes: [],
    errors: [],
    progress: [],
    sent: [],
    pdf: [],
    print: [],
    deadlines: []
  }
  let nextId = 100
  class Window extends EventEmitter {
    constructor(options) {
      super()
      this.id = nextId++
      this.options = options
      this.destroyed = false
      this.webContents = new EventEmitter()
      Object.assign(this.webContents, {
        id: this.id,
        mainFrame: {},
        setWindowOpenHandler: () => {},
        printToPDF: async (options) => {
          calls.pdf.push(options)
          return Buffer.from('%PDF-test')
        },
        print: (options, callback) => {
          calls.print.push(options)
          callback(!printReason, printReason)
        }
      })
      calls.windows.push(this)
    }
    isDestroyed() {
      return this.destroyed
    }
    loadFile() {
      return Promise.resolve()
    }
    destroy() {
      this.destroyed = true
      this.emit('closed')
    }
  }
  const api = loadTs(
    resolve('src/main/document-output.ts'),
    {
      electron: {
        BrowserWindow: Window,
        ipcMain: {
          handle: (key, handler) => handlers.set(key, handler),
          on: (key, handler) => listeners.set(key, handler)
        },
        dialog: {
          showSaveDialog: async () =>
            save ? await save : { canceled: false, filePath: '/tmp/export' },
          showErrorBox: (...args) => calls.errors.push(args)
        }
      },
      './docs': { PDF_EXT: /\.pdf$/i },
      './pdf-file': { filePasswords: new Map([['/tmp/source.pdf', password]]) },
      'fs/promises': {
        readFile: async (path) => {
          calls.reads.push(path)
          return Buffer.from('# Output snapshot')
        },
        writeFile: async (path, data) => {
          if (writeError) throw new Error(writeError)
          calls.writes.push({ path, data })
        }
      }
    },
    {
      __dirname: '/marky/out/main',
      process: { env: {} },
      setTimeout: (callback) => {
        calls.deadlines.push(callback)
        return callback
      },
      clearTimeout: () => {}
    }
  )
  api.registerDocumentOutputHandlers()
  const owner = {
    id: 1,
    isDestroyed: () => false,
    setProgressBar: (value) => calls.progress.push(value)
  }
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (...args) => calls.sent.push(args)
  })
  const options = {
    owner,
    contents,
    path: '/tmp/source.md',
    action: 'pdf',
    style: { lineSpacing: 'relaxed', readingFont: 'serif', textAlignment: 'justify' },
    locale: 'en',
    t: (key, values) => (values ? `${key}: ${values.detail}` : key),
    onBusyChange: () => {}
  }
  const event = (window) => ({
    sender: window.webContents,
    senderFrame: window.webContents.mainFrame
  })
  return { api, calls, owner, options, event, handlers, listeners }
}

test('cancelling the save picker creates no renderer or file and releases the owner', async () => {
  const h = setup({ save: { canceled: true } })
  await h.api.outputDocument(h.options)
  assert.equal(h.calls.windows.length, 0)
  assert.equal(h.calls.reads.length, 0)
  assert.equal(h.calls.writes.length, 0)
  assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
})

test('one owner cannot start overlapping output jobs', async () => {
  let finishSave
  const h = setup({
    save: new Promise((resolve) => {
      finishSave = resolve
    })
  })
  const first = h.api.outputDocument(h.options)
  assert.equal(h.api.isDocumentOutputBusy(h.owner), true)
  await h.api.outputDocument(h.options)
  finishSave({ canceled: true })
  await first
  assert.equal(h.calls.windows.length, 0)
  assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
})

test('only the output renderer can read its snapshot or release printing readiness', async () => {
  const h = setup()
  const pending = h.api.outputDocument(h.options)
  await tick()
  const window = h.calls.windows[0]
  const event = h.event(window)
  const payload = h.handlers.get('output:document')(event)
  assert.equal(payload.source, '# Output snapshot')
  assert.equal(payload.baseUrl, require('node:url').pathToFileURL(resolve('/tmp/source.md')).href)
  assert.equal(payload.lineSpacing, 'relaxed')
  assert.equal(payload.readingFont, 'serif')
  assert.equal(payload.textAlignment, 'justify')
  assert.throws(() => h.handlers.get('output:document')({ sender: { id: 9 } }))
  assert.throws(() => h.handlers.get('output:document')({ ...event, senderFrame: {} }))
  h.listeners.get('output:ready')({ ...event, senderFrame: {} })
  h.listeners.get('output:ready')(event, 42)
  await tick()
  assert.equal(h.calls.pdf.length, 0)
  h.listeners.get('output:ready')(event)
  await pending
  assert.equal(h.calls.pdf[0].scale, 1)
  assert.equal(h.calls.pdf[0].pageSize, 'A4')
  assert.equal(h.calls.writes[0].path, '/tmp/export.pdf')
  assert.equal(window.destroyed, true)
  assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
  assert.equal(h.api.isDocumentOutputWindow(window), false)
})

test('readiness failure and deadline expiry never export a partial document', async () => {
  for (const fail of ['renderer', 'deadline', 'closed']) {
    const h = setup()
    const pending = h.api.outputDocument(h.options)
    await tick()
    const window = h.calls.windows[0]
    if (fail === 'renderer') h.listeners.get('output:ready')(h.event(window), 'Image failed')
    else if (fail === 'deadline') h.calls.deadlines[0]()
    else window.destroy()
    await pending
    assert.equal(h.calls.pdf.length, 0)
    assert.equal(h.calls.writes.length, 0)
    assert.equal(h.calls.errors.length, 1)
    assert.equal(window.destroyed, true)
    assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
  }
})

test('print uses the native dialog and cancellation is quiet', async () => {
  const h = setup({ printReason: 'Print job canceled' })
  const pending = h.api.outputDocument({ ...h.options, action: 'print' })
  await tick()
  h.listeners.get('output:ready')(h.event(h.calls.windows[0]))
  await pending
  assert.equal(h.calls.print[0].silent, false)
  assert.equal(h.calls.errors.length, 0)
  assert.equal(h.calls.writes.length, 0)
  assert.equal(h.calls.windows[0].destroyed, true)
})

test('a failed PDF save reports an error and cleans up the output job', async () => {
  const h = setup({ writeError: 'Disk full' })
  const pending = h.api.outputDocument(h.options)
  await tick()
  h.listeners.get('output:ready')(h.event(h.calls.windows[0]))
  await pending
  assert.match(h.calls.errors[0][1], /Disk full/)
  assert.equal(h.calls.windows[0].destroyed, true)
  assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
})

const printPdf = async (h) => {
  const pending = h.api.outputDocument({ ...h.options, path: '/tmp/source.pdf', action: 'print' })
  await tick()
  return { pending, event: h.event(h.calls.windows[0]) }
}

test('a PDF is handed over as bytes with the password that opened it', async () => {
  const h = setup({ password: 'secret' })
  const { pending, event } = await printPdf(h)
  const payload = h.handlers.get('output:document')(event)
  assert.equal(String(payload.data), '# Output snapshot')
  assert.equal(payload.password, 'secret')
  assert.equal(payload.title, 'source.pdf')
  h.listeners.get('output:ready')(event)
  await pending
  assert.equal(h.calls.print.length, 1)
})

test('each page moves the deadline and shows progress until the print dialog opens', async () => {
  const h = setup()
  const { pending, event } = await printPdf(h)
  const progress = h.listeners.get('output:progress')
  progress({ ...event, senderFrame: {} }, 1, 4)
  progress(event, '1', 4)
  assert.equal(h.calls.sent.length, 0)
  progress(event, 1, 4)
  assert.equal(h.calls.deadlines.length, 2)
  assert.deepEqual(h.calls.progress, [0.25])
  assert.deepEqual({ ...h.calls.sent[0][1] }, { done: 1, total: 4 })
  h.listeners.get('output:ready')(event)
  await pending
  assert.equal(h.calls.progress.at(-1), -1)
  assert.equal(h.calls.sent.at(-1)[1], null)
})

test('cancel, or closing the document, stops a print quietly before its dialog', async () => {
  for (const stop of ['cancel', 'close']) {
    const h = setup()
    const { pending } = await printPdf(h)
    h.listeners.get('output:cancel')({ sender: {} })
    assert.equal(h.api.isDocumentOutputBusy(h.owner), true)
    if (stop === 'cancel') h.listeners.get('output:cancel')({ sender: h.options.contents })
    else h.options.contents.emit('destroyed')
    await pending
    assert.equal(h.calls.print.length, 0)
    assert.equal(h.calls.errors.length, 0)
    assert.equal(h.calls.windows[0].destroyed, true)
    assert.equal(h.options.contents.listenerCount('destroyed'), 0)
    assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
  }
})

test('a PDF that forbids printing says so in a plain sentence', async () => {
  const h = setup()
  const { pending, event } = await printPdf(h)
  h.listeners.get('output:ready')(event, 'output.printForbidden')
  await pending
  assert.equal(h.calls.print.length, 0)
  assert.deepEqual(h.calls.errors, [['output.failedTitle', 'output.printForbidden']])
})

test('an open page goes to PDF or paper itself, without a window or reading its file', async () => {
  const h = setup()
  const calls = []
  const page = {
    printToPDF: async () => (calls.push('pdf'), Buffer.from('%PDF-page')),
    print: (_options, callback) => (calls.push('print'), callback(true, ''))
  }
  await h.api.outputDocument({ ...h.options, path: '/tmp/book.epub', page })
  await h.api.outputDocument({ ...h.options, path: '/tmp/book.epub', page, action: 'print' })
  assert.deepEqual(calls, ['pdf', 'print'])
  assert.equal(h.calls.windows.length, 0)
  assert.equal(h.calls.reads.length, 0)
  assert.equal(String(h.calls.writes[0].data), '%PDF-page')
  assert.equal(h.api.isDocumentOutputBusy(h.owner), false)
})
