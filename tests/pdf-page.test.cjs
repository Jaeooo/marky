const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function setup({ ratio = 2, rotation = 0, contentPromise } = {}) {
  const calls = { canvasCancels: 0, textCancels: 0, text: [] }
  const canvas = {
    style: {},
    getContext: () => ({}),
    drawn: true,
    setAttribute: (name) => {
      if (name === 'data-drawn') canvas.drawn = true
    },
    removeAttribute: (name) => {
      if (name === 'data-drawn') canvas.drawn = false
    }
  }
  const container = {
    children: [],
    replaceChildren: (...children) => {
      container.children = children
    }
  }
  const document = {
    createElement: () => {
      const element = {
        style: {
          setProperty: (key, value) => {
            element.style[key] = value
          }
        },
        children: [],
        replaceChildren: () => {},
        remove: () => {
          container.children = container.children.filter((child) => child !== element)
        }
      }
      return element
    }
  }
  const content = {
    items: [
      {
        str: 'Selectable PDF text',
        hasEOL: true,
        transform: [10, 0, 0, 10, 0, 0],
        width: 90,
        height: 10
      }
    ],
    styles: {}
  }
  const pdfjs = {
    TextLayer: class {
      constructor(options) {
        this.options = options
        calls.text.push(this)
      }
      async render() {
        this.options.container.content = this.options.textContentSource
      }
      cancel() {
        calls.textCancels++
      }
    }
  }
  const page = {
    getViewport: ({ scale }) => {
      calls.viewport = {
        scale,
        rotation,
        width: (rotation === 90 ? 792 : 612) * scale,
        height: (rotation === 90 ? 612 : 792) * scale
      }
      return calls.viewport
    },
    getTextContent: (options) => {
      assert.equal(options.disableNormalization, true)
      return contentPromise ?? Promise.resolve(content)
    },
    render: (options) => {
      calls.canvas = options
      return {
        promise: Promise.resolve(),
        cancel: () => {
          calls.canvasCancels++
        }
      }
    }
  }
  const { renderPdfPage } = loadTs(
    resolve('src/renderer/src/pdf/render-page.ts'),
    {
      'pdfjs-dist': pdfjs,
      './links': { addPdfLinks: async () => {} },
      './comment-marks': { addPdfComments: async () => {} }
    },
    { document, window: { devicePixelRatio: ratio } }
  )
  return { calls, canvas, container, page, renderPdfPage }
}

test('retina canvas and text use the same CSS viewport at reduced and enlarged zoom', async () => {
  for (const zoom of [0.5, 1, 1.25, 3]) {
    const h = setup()
    const layer = await h.renderPdfPage(h.page, h.canvas, h.container, zoom).promise
    assert.equal(layer, h.calls.text[0])
    assert.equal(h.canvas.width, Math.ceil(612 * zoom * 2))
    assert.equal(h.canvas.style.width, `${612 * zoom}px`)
    assert.deepEqual(Array.from(h.calls.canvas.transform), [2, 0, 0, 2, 0, 0])
    assert.equal(h.calls.text[0].options.viewport, h.calls.canvas.viewport)
    assert.equal(h.container.children[0].style['--scale-factor'], String(zoom))
    assert.equal(h.container.children[0].content.items[0].str, 'Selectable PDF text')
  }
})

test('rotated pages preserve the PDF viewport and do not double-scale normal-density displays', async () => {
  const h = setup({ ratio: 1, rotation: 90 })
  await h.renderPdfPage(h.page, h.canvas, h.container, 0.8).promise
  assert.equal(h.canvas.style.width, `${792 * 0.8}px`)
  assert.equal(h.calls.canvas.transform, undefined)
  assert.equal(h.calls.text[0].options.viewport.rotation, 90)
})

test('a superseded page cannot attach text after its extraction completes', async () => {
  const content = deferred()
  const h = setup({ contentPromise: content.promise })
  const task = h.renderPdfPage(h.page, h.canvas, h.container, 1)
  task.cancel()
  content.resolve({
    items: [
      { str: 'Old page', hasEOL: false, transform: [10, 0, 0, 10, 0, 0], width: 90, height: 10 }
    ],
    styles: {}
  })
  await task.promise
  assert.equal(h.calls.canvasCancels, 1)
  assert.equal(h.calls.text.length, 0)
  assert.equal(h.container.children.length, 0)
})

test('cancelling a rendered layer detaches its root while preserving the next render', async () => {
  const h = setup()
  const old = h.renderPdfPage(h.page, h.canvas, h.container, 1)
  await old.promise
  const oldRoot = h.container.children[0]
  const next = h.renderPdfPage(h.page, h.canvas, h.container, 2)
  old.cancel()
  await next.promise
  assert.equal(h.calls.textCancels, 1)
  assert.equal(h.container.children.length, 1)
  assert.notEqual(h.container.children[0], oldRoot)
  assert.equal(h.container.children[0].style['--scale-factor'], '2')
})

test('image-only pages still render and produce an empty selectable layer', async () => {
  const h = setup({ contentPromise: Promise.resolve({ items: [], styles: {} }) })
  await h.renderPdfPage(h.page, h.canvas, h.container, 1).promise
  assert.equal(h.canvas.width, 1224)
  assert.equal(h.container.children[0].content.items.length, 0)
})

test('the canvas is marked drawn once its pixels are there, not while it renders or after a cancel', async () => {
  const first = setup()
  const task = first.renderPdfPage(first.page, first.canvas, first.container, 1)
  assert.equal(first.canvas.drawn, false)
  await task.promise
  assert.equal(first.canvas.drawn, true)

  const second = setup()
  const cancelled = second.renderPdfPage(second.page, second.canvas, second.container, 1)
  cancelled.cancel()
  await cancelled.promise
  assert.equal(second.canvas.drawn, false)
})
