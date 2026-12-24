const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

function harness() {
  const slots = []
  const indexes = []
  const observers = []
  const frames = new Map()
  let cursor = 0,
    dirty = false,
    pending = [],
    controller,
    frameId = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => value === b[i])
  const state = (value) => {
    const slot = cursor++
    if (!(slot in slots)) slots[slot] = { value }
    return [
      slots[slot].value,
      (next) => {
        const value = typeof next === 'function' ? next(slots[slot].value) : next
        if (value !== slots[slot].value) {
          slots[slot].value = value
          dirty = true
        }
      }
    ]
  }
  const effect = (callback, deps) => {
    const slot = cursor++
    const previous = slots[slot]
    if (!previous || !same(previous.deps, deps))
      pending.push(() => {
        previous?.cleanup?.()
        slots[slot] = { deps, cleanup: callback() }
      })
  }
  class Observer {
    constructor(callback) {
      this.callback = callback
      this.disconnected = false
      observers.push(this)
    }
    observe() {}
    disconnect() {
      this.disconnected = true
    }
  }
  class Index {
    constructor(article) {
      this.article = article
      this.queries = []
      this.invalidations = 0
      indexes.push(this)
    }
    find(query, how) {
      this.queries.push(query)
      if (this.article.places && query.trim())
        return this.article.places[how.wholeWord ? 'word' : 'all'].map((place) => ({
          place,
          compareBoundaryPoints: (_how, other) => place - other.place
        }))
      return query.trim() && this.article.text.includes(query) ? [{}] : []
    }
    invalidate() {
      this.invalidations++
    }
  }
  const react = {
    useState: state,
    useRef(value) {
      const slot = cursor++
      return (slots[slot] ??= { current: value })
    },
    useCallback(callback, deps) {
      const slot = cursor++
      if (!slots[slot] || !same(slots[slot].deps, deps)) slots[slot] = { deps, callback }
      return slots[slot].callback
    },
    useEffect: effect,
    useLayoutEffect: effect
  }
  const { useDocumentSearch } = loadTs(
    join(__dirname, '../src/renderer/src/search/useDocumentSearch.ts'),
    {
      react,
      './document-text-index': { DocumentTextIndex: Index },
      './search-options': { useSearchOptions: () => options.how }
    },
    {
      window: { addEventListener() {}, removeEventListener() {} },
      // The typing delay runs at once here; these tests are about index lifecycles.
      setTimeout(callback) {
        callback()
        return 0
      },
      clearTimeout() {},
      CSS: { highlights: new Map() },
      Highlight: Set,
      MutationObserver: Observer,
      ResizeObserver: Observer,
      requestAnimationFrame(callback) {
        frames.set(++frameId, callback)
        return frameId
      },
      cancelAnimationFrame(id) {
        frames.delete(id)
      }
    }
  )
  const options = {
    articleRef: { current: { text: 'needle', ownerDocument: { documentElement: {} }, focus() {} } },
    scrollRef: { current: null },
    documentKey: 'a.md',
    suspended: false,
    how: {}
  }
  const render = () => {
    for (let turn = 0; turn < 20; turn++) {
      cursor = 0
      dirty = false
      pending = []
      controller = useDocumentSearch(options)
      for (const callback of pending) callback()
      if (!dirty) return controller
    }
    throw new Error('hook did not settle')
  }
  const flush = () => {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const callback of callbacks) callback()
    return render()
  }
  return { render, flush, indexes, observers, frames, options }
}

test('query edits keep one index; DOM and resize changes rebuild results without another keystroke', () => {
  const h = harness()
  h.render().openSearch()
  h.render().updateQuery('needle')
  assert.equal(h.render().total, 1)
  h.render().updateQuery('missing')
  assert.equal(h.render().total, 0)
  assert.equal(h.indexes.length, 1)
  h.options.articleRef.current.text = 'missing'
  h.observers[0].callback()
  h.observers[1].callback()
  assert.equal(h.frames.size, 1, 'invalidations share one frame')
  assert.equal(h.flush().total, 1)
  assert.equal(h.indexes[0].invalidations, 2)
})

test('changing documents never searches the new article with the previous query', () => {
  const h = harness()
  h.render().openSearch()
  h.render().updateQuery('needle')
  assert.equal(h.render().total, 1)
  h.options.documentKey = 'b.md'
  h.options.articleRef.current = {
    text: 'new document',
    ownerDocument: { documentElement: {} },
    focus() {}
  }
  assert.equal(h.render().isOpen, false)
  assert.equal(h.indexes.length, 1, 'new article stays unindexed until search opens')
  assert.ok(h.observers.every((observer) => observer.disconnected))
  h.render().openSearch()
  assert.equal(h.render().query, '')
  assert.ok(h.indexes[1].queries.every((query) => query === ''))
})

test('closing or suspending search cancels pending invalidation and releases the old index', () => {
  const h = harness()
  h.render().openSearch()
  h.render().updateQuery('needle')
  h.render()
  h.observers[0].callback()
  h.render().closeSearch()
  assert.equal(h.render().isOpen, false)
  assert.equal(h.frames.size, 0)
  h.render().openSearch()
  h.render()
  assert.equal(h.indexes.length, 2)
  h.options.suspended = true
  assert.equal(h.render().total, 0)
  h.options.suspended = false
  assert.equal(h.render().total, 1)
  assert.equal(h.indexes.length, 3)
})

test('another option searches again and stays at the match, or goes to the next one', () => {
  const h = harness()
  h.options.articleRef.current.places = { all: [1, 2, 3, 4, 5], word: [2, 4] }
  h.render().openSearch()
  h.render().updateQuery('needle')
  h.render().move(1)
  h.render().move(1)
  assert.equal(h.render().activeIndex, 2)
  h.options.how = { wholeWord: true }
  h.render()
  assert.equal(h.render().total, 2)
  assert.equal(h.render().activeIndex, 1, 'from 3 to 4')
  h.options.how = {}
  h.render()
  assert.equal(h.render().total, 5)
  assert.equal(h.render().activeIndex, 3, 'still at 4')
})
