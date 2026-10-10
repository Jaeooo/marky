const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const tick = () => new Promise(setImmediate)
const deferred = () => {
  let resolve
  const promise = new Promise((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

function setup({ pending = false, fonts = Promise.resolve(), images = [], wide = [] } = {}) {
  const calls = { layouts: 0, disconnected: 0, observers: [] }
  class Observer {
    constructor(callback) {
      this.callback = callback
      calls.observers.push(this)
    }
    observe() {}
    disconnect() {
      calls.disconnected++
    }
  }
  const article = {
    clientWidth: 400,
    querySelector: () => (pending ? {} : null),
    querySelectorAll: (selector) => (selector === 'img' ? images : wide),
    getBoundingClientRect: () => {
      calls.layouts++
    }
  }
  const { prepareOutputDocument } = loadTs(
    resolve('src/renderer/src/output/prepare-document.ts'),
    {},
    {
      MutationObserver: Observer,
      document: { fonts: { ready: fonts } }
    }
  )
  return {
    prepareOutputDocument,
    article,
    calls,
    finishDiagram: () => {
      pending = false
      calls.observers[0].callback()
    }
  }
}

test('pagination waits for diagrams, fonts and decoded images together', async () => {
  const fonts = deferred()
  const image = deferred()
  const img = { loading: 'lazy', decode: () => image.promise }
  const h = setup({ pending: true, fonts: fonts.promise, images: [img] })
  const work = h.prepareOutputDocument(h.article, new AbortController().signal)
  await tick()
  assert.equal(h.calls.layouts, 0)
  h.finishDiagram()
  fonts.resolve()
  await tick()
  assert.equal(img.loading, 'eager')
  assert.equal(h.calls.layouts, 0)
  image.resolve()
  await work
  assert.equal(h.calls.layouts, 1)
  assert.equal(h.calls.disconnected, 1)
})

test('aborted preparation detaches its observer and cannot reach final layout', async () => {
  const h = setup({ pending: true })
  const controller = new AbortController()
  const work = h.prepareOutputDocument(h.article, controller.signal)
  controller.abort()
  await assert.rejects(work, /aborted/)
  assert.equal(h.calls.disconnected, 1)
  assert.equal(h.calls.layouts, 0)
})

test('only overflowing math and tables shrink to the available page width', async () => {
  const normal = { scrollWidth: 300, style: {} }
  const formula = { scrollWidth: 1000, style: {} }
  const table = { scrollWidth: 800, style: {} }
  const h = setup({ wide: [normal, formula, table] })
  await h.prepareOutputDocument(h.article, new AbortController().signal)
  assert.equal(normal.style.zoom, undefined)
  assert.equal(formula.style.zoom, '0.4')
  assert.equal(table.style.zoom, '0.5')
})
