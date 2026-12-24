const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const FLAGS = { PRINT: 4, PRINT_HIGH_QUALITY: 2048 }

function setup({ sizes = [[612, 792]], permissions = null, password } = {}) {
  const calls = { renders: [], pictures: 0, terminated: 0, revoked: 0, destroyed: 0 }
  const locked = Object.assign(new Error('No password given'), { name: 'PasswordException' })
  const doc = {
    numPages: sizes.length,
    getPermissions: async () => permissions,
    getPage: async (number) => ({
      getViewport: ({ scale }) => ({
        width: sizes[number - 1][0] * scale,
        height: sizes[number - 1][1] * scale,
        scale
      }),
      render: ({ viewport, intent }) => {
        calls.renders.push({ number, intent, dpi: Math.round(viewport.scale * 72) })
        return { promise: Promise.resolve() }
      },
      cleanup: () => {}
    })
  }
  const pdfjs = {
    GlobalWorkerOptions: {},
    PermissionFlag: FLAGS,
    getDocument: (options) => ({
      promise: options.password === password ? Promise.resolve(doc) : Promise.reject(locked),
      destroy: async () => void calls.destroyed++
    })
  }
  class Worker {
    postMessage() {
      calls.pictures++
      setImmediate(() => this.onmessage({ data: {} }))
    }
    terminate() {
      calls.terminated++
    }
  }
  class Image {
    set src(_url) {
      setImmediate(() => this.onload())
    }
  }
  const root = {
    children: [],
    replaceChildren: (...items) => (root.children = items),
    append: (item) => root.children.push(item)
  }
  const api = loadTs(
    resolve('src/renderer/src/output/pdf-sheets.ts'),
    {
      'pdfjs-dist': pdfjs,
      'pdfjs-dist/build/pdf.worker.mjs?url': { default: 'worker' },
      './encode-page.worker?worker': { default: Worker, __esModule: true }
    },
    {
      performance,
      Image,
      URL: { createObjectURL: () => 'blob:1', revokeObjectURL: () => calls.revoked++ },
      createImageBitmap: async () => ({}),
      document: {
        createElement: () => ({
          text: '',
          children: [],
          style: {
            setProperty(key, value) {
              this[key] = value
            }
          },
          getContext: () => ({}),
          append(item) {
            if (typeof item === 'string') this.text += item
            else this.children.push(item)
          }
        })
      }
    }
  )
  const run = (signal = new AbortController().signal, given = password) =>
    api.preparePdfSheets(root, { title: 'a', data: [], password: given }, signal, () => {})
  return { api, calls, root, run }
}

test('every page gets one sheet of its own size, and equal sizes share a paper', async () => {
  const h = setup({
    sizes: [
      [594.96, 841.92],
      [841.92, 594.96],
      [594.96, 841.92]
    ]
  })
  await h.run()
  const [style, ...sheets] = h.root.children
  assert.deepEqual(
    sheets.map(({ style }) => [style.height, style.page]),
    [
      ['calc(842pt - 1px)', 'pdf-595x842'],
      ['calc(595pt - 1px)', 'pdf-842x595'],
      ['calc(842pt - 1px)', 'pdf-595x842']
    ]
  )
  assert.equal(style.text.match(/@page/g).length, 2)
  assert.match(style.text, /@page pdf-842x595 { size: 842pt 595pt; margin: 0 }/)
  assert.deepEqual(h.calls.renders[0], { number: 1, intent: 'print', dpi: 300 })
  assert.equal(h.calls.pictures, 3)
  assert.equal(h.calls.revoked, 3)
  assert.equal(h.calls.terminated, 2)
  assert.equal(h.calls.destroyed, 1)
})

test('long documents and posters get fewer pixels', () => {
  const { api } = setup()
  assert.equal(api.printDpi(500), 300)
  assert.equal(api.printDpi(2000), 150)
  assert.equal(api.printDpi(9000), 150)
  assert.equal(api.printScale(612, 792, 300), 300 / 72)
  const scale = api.printScale(2384, 3370, 300)
  assert.ok(2384 * scale * 3370 * scale <= 2 ** 25 + 1)
})

test('the print permissions of a PDF are followed', async () => {
  await assert.rejects(setup({ permissions: [16] }).run(), { message: 'output.printForbidden' })
  const rough = setup({ permissions: [FLAGS.PRINT] })
  await rough.run()
  assert.equal(rough.calls.renders[0].dpi, 150)
  const full = setup({ permissions: [FLAGS.PRINT, FLAGS.PRINT_HIGH_QUALITY] })
  await full.run()
  assert.equal(full.calls.renders[0].dpi, 300)
})

test('a protected PDF needs its password', async () => {
  const h = setup({ password: 'secret' })
  await h.run()
  await assert.rejects(h.run(undefined, 'wrong'), { message: 'output.pdfLocked' })
})

test('an aborted run leaves the bytes for the next one', async () => {
  const h = setup()
  const controller = new AbortController()
  controller.abort()
  await h.run(controller.signal)
  assert.equal(h.calls.destroyed, 0)
  assert.equal(h.calls.renders.length, 0)
})
