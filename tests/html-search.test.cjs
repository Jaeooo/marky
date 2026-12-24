const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { createHtmlSearchEngine } = loadTs(resolve('src/renderer/src/html/html-search-engine.ts'))

function setup() {
  const listeners = new Map()
  const requests = []
  const stops = []
  const updates = []
  let failFind = false
  const view = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => {
      if (listeners.get(name) === fn) listeners.delete(name)
    },
    findInPage: (query, options) => {
      if (failFind) throw new Error('Guest detached')
      const id = requests.length + 1
      requests.push({ id, query, ...options })
      return id
    },
    stopFindInPage: (action) => stops.push(action)
  }
  const engine = createHtmlSearchEngine(view, (next) => updates.push(next))
  const emit = (name, value = {}) => listeners.get(name)?.(value)
  const result = (id, matches, ordinal, final = true) =>
    emit('found-in-page', {
      result: { requestId: id, matches, activeMatchOrdinal: ordinal, finalUpdate: final }
    })
  return {
    engine,
    requests,
    stops,
    updates,
    listeners,
    emit,
    result,
    latest: () => updates.at(-1),
    failFind: (value) => {
      failFind = value
    }
  }
}

test('queries wait for guest readiness and search the latest literal text without executing scripts', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.engine.search('old')
  h.engine.search('a+b[0].* 한글 😀')
  assert.equal(h.requests.length, 0)
  assert.equal(h.latest().pending, true)
  h.emit('dom-ready')
  assert.deepEqual(h.requests, [
    { id: 1, query: 'a+b[0].* 한글 😀', forward: true, findNext: true, matchCase: false }
  ])
  h.result(1, 3, 1, false)
  assert.equal(h.latest().pending, true)
  h.result(1, 3, 1)
  assert.equal(h.latest().pending, false)
  assert.equal(h.latest().total, 3)
})

test('navigation uses native forward/backward find and accepts wrapped match ordinals', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('needle')
  h.result(1, 3, 1)
  h.engine.move(-1)
  assert.equal(h.requests[1].findNext, false)
  assert.equal(h.requests[1].forward, false)
  h.result(2, 3, 3)
  assert.equal(h.latest().activeIndex, 2)
  h.engine.move(1)
  assert.equal(h.requests[2].forward, true)
  assert.equal(h.requests[2].findNext, false)
  h.result(3, 3, 1)
  assert.equal(h.latest().activeIndex, 0)
})

test('a replaced query discards late results from older native request IDs', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('old')
  h.engine.search('new')
  assert.equal(h.requests[1].findNext, true)
  const count = h.updates.length
  h.result(1, 99, 20)
  assert.equal(h.updates.length, count)
  assert.equal(h.latest().pending, true)
  h.result(2, 2, 1)
  assert.equal(h.latest().query, 'new')
  assert.equal(h.latest().total, 2)
})

test('close clears native highlights, ignores in-flight results and keeps the query for reopen', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('needle')
  h.result(1, 3, 2)
  h.engine.close()
  const count = h.updates.length
  h.result(1, 99, 40)
  h.engine.move(1)
  assert.equal(h.updates.length, count)
  assert.equal(h.stops.at(-1), 'clearSelection')
  assert.equal(h.latest().query, 'needle')
  h.engine.search('needle')
  assert.equal(h.requests.length, 2)
  h.result(2, 3, 2)
  assert.equal(h.latest().activeIndex, 1)
})

test('blank and absent queries clear results and disable navigation', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('missing')
  h.result(1, 0, 0)
  h.engine.move(1)
  assert.equal(h.requests.length, 1)
  h.engine.search(' \t ')
  assert.equal(h.latest().query, '')
  assert.equal(h.latest().total, 0)
  assert.equal(h.latest().pending, false)
  assert.equal(h.stops.at(-1), 'clearSelection')
})

test('reloading invalidates old results and waits for the next document to be ready', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('needle')
  h.result(1, 3, 1)
  h.emit('did-start-loading')
  const count = h.updates.length
  h.result(1, 7, 4)
  assert.equal(h.updates.length, count)
  assert.equal(h.latest().pending, true)
  h.emit('dom-ready')
  assert.equal(h.requests.length, 2)
  h.result(2, 4, 1)
  assert.equal(h.latest().total, 4)
})

test('main-frame failure settles search while cancelled navigation and subframe errors do not', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.engine.search('needle')
  h.emit('did-fail-load', { isMainFrame: false, errorCode: -105 })
  h.emit('did-fail-load', { isMainFrame: true, errorCode: -3 })
  assert.equal(h.latest().failed, false)
  h.emit('did-fail-load', { isMainFrame: true, errorCode: -6 })
  h.emit('dom-ready')
  assert.equal(h.latest().failed, true)
  assert.equal(h.latest().pending, false)
  assert.equal(h.requests.length, 0)
  h.emit('did-start-loading')
  h.emit('dom-ready')
  h.result(1, 1, 1)
  assert.equal(h.latest().failed, false)
})

test('a detached native finder reports failure and disposal detaches every listener', () => {
  const h = setup()
  h.emit('dom-ready')
  h.failFind(true)
  h.engine.search('needle')
  assert.equal(h.latest().failed, true)
  assert.equal(h.latest().pending, false)
  const lateResult = h.listeners.get('found-in-page')
  h.engine.dispose()
  assert.equal(h.listeners.size, 0)
  const count = h.updates.length
  lateResult({ result: { requestId: 1, matches: 3, activeMatchOrdinal: 1, finalUpdate: true } })
  h.engine.search('ignored')
  assert.equal(h.updates.length, count)
})

test('match case starts a new native search', (t) => {
  const h = setup()
  t.after(() => h.engine.dispose())
  h.emit('dom-ready')
  h.engine.search('needle', false)
  h.result(1, 3, 2)
  h.engine.search('needle', true)
  assert.equal(h.requests[1].matchCase, true)
  assert.equal(h.requests[1].findNext, true)
  assert.equal(h.latest().pending, true)
  h.result(2, 1, 1)
  h.engine.move(1)
  assert.equal(h.requests[2].matchCase, true)
})
