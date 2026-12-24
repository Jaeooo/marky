const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { normalizeReadingPosition, restoredPage } = loadTs(resolve('src/shared/reading-position.ts'))
const { ReadingPositions } = loadTs(resolve('src/main/reading-positions.ts'))
const position = { zoom: 1.25, scrollTop: 800.5, scrollLeft: 12 }
const plain = (value) => JSON.parse(JSON.stringify(value))

function history(t, initial) {
  const dir = mkdtempSync(join(tmpdir(), 'marky-reading-test-'))
  const path = join(dir, 'reading-positions.json')
  if (initial !== undefined) writeFileSync(path, initial)
  const store = new ReadingPositions(path)
  t.after(() => {
    store.flush()
    rmSync(dir, { recursive: true, force: true })
  })
  return { path, store }
}

test('saved positions require a supported zoom and safe non-negative coordinates/page', () => {
  assert.deepEqual(plain(normalizeReadingPosition(position)), position)
  for (const bad of [
    null,
    {},
    { ...position, zoom: 9 },
    { ...position, scrollTop: NaN },
    { ...position, scrollTop: -1 },
    { ...position, scrollLeft: Infinity },
    { ...position, page: 0 },
    { ...position, page: 1.5 },
    { ...position, end: 0 },
    { ...position, end: Infinity },
    { ...position, end: '9' }
  ])
    assert.equal(normalizeReadingPosition(bad), null)
  assert.equal(normalizeReadingPosition({ ...position, scrollTop: 1e12 }).scrollTop, 1e9)
  assert.equal(normalizeReadingPosition({ ...position, page: 3, end: 9 }).end, 9)
})

test('restored PDF pages are clamped to the available pages', () => {
  assert.equal(restoredPage(undefined, 4), 1)
  assert.equal(restoredPage(3, 4), 3)
  assert.equal(restoredPage(10, 4), 4)
  assert.equal(restoredPage(1, 1), 1)
})

test('file positions survive an application restart and remain independent', (t) => {
  const { path, store } = history(t)
  store.set('/a.md', position)
  store.set('/b.pdf', { zoom: 2, scrollTop: 200, scrollLeft: 0, page: 3 })
  store.flush()
  const reopened = new ReadingPositions(path)
  assert.deepEqual(plain(reopened.get('/a.md')), position)
  assert.equal(reopened.get('/b.pdf').page, 3)
  assert.equal(reopened.get('/missing.md'), undefined)
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).version, 1)
  const copy = reopened.get('/a.md')
  copy.scrollTop = 0
  assert.equal(reopened.get('/a.md').scrollTop, 800.5)
})

test('a shared store merges window updates without erasing other files', (t) => {
  const { path, store } = history(t)
  store.set('/a.md', position)
  store.set('/b.md', { ...position, zoom: 0.8 })
  store.set('/a.md', { ...position, scrollTop: 1400 })
  store.flush()
  const reopened = new ReadingPositions(path)
  assert.equal(reopened.get('/a.md').scrollTop, 1400)
  assert.equal(reopened.get('/b.md').zoom, 0.8)
})

test('damaged history and invalid records never prevent opening a document', (t) => {
  assert.equal(history(t, '{bad json').store.get('/a.md'), undefined)
  const saved = JSON.stringify({
    version: 1,
    entries: [
      null,
      { path: '/bad.md', position: { ...position, zoom: -1 } },
      { path: '/good.md', position }
    ]
  })
  assert.deepEqual(plain(history(t, saved).store.get('/good.md')), position)
  assert.equal(
    history(t, JSON.stringify({ version: 99, entries: [] })).store.get('/a.md'),
    undefined
  )
})

test('history is bounded and keeps the most recently updated files', (t) => {
  const { store } = history(t)
  for (let i = 0; i < 500; i++) store.set(`/file-${i}.md`, position)
  store.set('/file-0.md', { ...position, scrollTop: 900 })
  store.set('/new.md', position)
  assert.equal(store.get('/file-1.md'), undefined)
  assert.equal(store.get('/file-0.md').scrollTop, 900)
  assert.deepEqual(plain(store.get('/new.md')), position)
})

function scrollHarness(initialPosition, initialAnchor) {
  const window = new EventTarget()
  const scroller = new EventTarget()
  let maxTop = 1000
  let top = 0
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => top,
    set: (n) => {
      top = Math.min(maxTop, n)
    }
  })
  scroller.scrollLeft = 0
  const saves = []
  const refs = []
  let cursor = 0
  let resize
  const effects = []
  const anchor = {
    scrollIntoView: () => {
      scroller.scrollTop = 240
    }
  }
  const react = {
    useRef: (value) => refs[cursor++] ?? (refs[cursor - 1] = { current: value }),
    useLayoutEffect: (fn) => effects.push(fn),
    useEffect: (fn) => effects.push(fn)
  }
  const { useReadingScroll } = loadTs(
    resolve('src/renderer/src/reading/useReadingScroll.ts'),
    { react },
    {
      window,
      // Saves are throttled by a timer; here it fires at once.
      setTimeout: (fn) => void fn(),
      clearTimeout: () => {},
      document: { getElementById: (id) => (id === '읽기-설정' ? anchor : null) },
      ResizeObserver: class {
        constructor(fn) {
          resize = fn
        }
        observe() {}
        disconnect() {}
      }
    }
  )
  const options = {
    scrollRef: { current: scroller },
    contentRef: { current: { contains: (node) => node === anchor } },
    documentKey: '/a.md',
    initialPosition,
    initialAnchor,
    zoom: initialPosition?.zoom ?? 1,
    onChange: (value) => saves.push(plain(value))
  }
  useReadingScroll(options)
  const cleanup = effects.map((fn) => fn()).filter(Boolean)
  return {
    scroller,
    saves,
    window,
    resize: () => resize(),
    grow: (max) => {
      maxTop = max
      resize()
    },
    scroll: (to) => {
      scroller.scrollTop = to
      scroller.dispatchEvent(new Event('scroll'))
    },
    changeZoom: (zoom) => {
      cursor = 0
      effects.length = 0
      useReadingScroll({ ...options, zoom })
      effects[1]()
    },
    cleanup: () => cleanup.forEach((fn) => fn())
  }
}

test('restoration waits for late layout and does not overwrite the saved target with a clamp', () => {
  const h = scrollHarness({ ...position, scrollTop: 1500 })
  assert.equal(h.scroller.scrollTop, 1000)
  h.scroller.dispatchEvent(new Event('scroll'))
  assert.equal(h.saves.length, 0)
  h.grow(2000)
  assert.equal(h.scroller.scrollTop, 1500)
  h.cleanup()
})

test('user and search scrolling take ownership; later layout never pulls the reader back', () => {
  const h = scrollHarness(position)
  h.window.dispatchEvent(new Event('wheel'))
  h.scroll(950)
  h.grow(3000)
  assert.equal(h.scroller.scrollTop, 950)
  assert.equal(h.saves.at(-1).scrollTop, 950)
  h.cleanup()
  const search = scrollHarness(position)
  search.scroll(100)
  search.resize()
  assert.equal(search.scroller.scrollTop, 100)
  search.cleanup()
})

test('zoom changes save the latest scale without reapplying the opening position', () => {
  const h = scrollHarness(position)
  h.scroll(950)
  h.changeZoom(2)
  h.resize()
  assert.equal(h.saves.at(-1).zoom, 2)
  assert.equal(h.scroller.scrollTop, 950)
  h.cleanup()
})

test('a fragment opens at its heading, saves that visit and yields to user scrolling', () => {
  const h = scrollHarness(position, '#%EC%9D%BD%EA%B8%B0-%EC%84%A4%EC%A0%95')
  assert.equal(h.scroller.scrollTop, 240)
  assert.equal(h.saves.at(-1).scrollTop, 240)
  h.window.dispatchEvent(new Event('wheel'))
  h.scroll(700)
  h.grow(2000)
  assert.equal(h.scroller.scrollTop, 700)
  h.cleanup()
})

test('empty/top fragments open at the top; missing or malformed fragments retain saved position', () => {
  for (const hash of ['#', '#top']) {
    const h = scrollHarness(position, hash)
    assert.equal(h.scroller.scrollTop, 0)
    h.cleanup()
  }
  for (const hash of ['#missing', '#%ZZ']) {
    const h = scrollHarness(position, hash)
    assert.equal(h.scroller.scrollTop, position.scrollTop)
    h.cleanup()
  }
})
