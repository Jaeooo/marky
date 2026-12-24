const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const path = join(__dirname, '../src/renderer/src/headings/active-heading.ts')
const output = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText
const exported = {}
vm.runInNewContext(output, { exports: exported })
const { findActiveHeading } = exported
const loadTs = require('./helpers/load-ts.cjs')
const viewport = { top: 40, height: 600, scrollTop: 0, scrollHeight: 2000 }

test('the document title is current before the first heading reaches the reading line', () => {
  assert.equal(
    findActiveHeading(
      [
        { id: 'title', top: 80 },
        { id: 'section', top: 400 }
      ],
      viewport
    ),
    'title'
  )
})

test('a section becomes current at the reading line and stays current through its body', () => {
  const headings = [
    { id: 'title', top: -200 },
    { id: 'section', top: 64 },
    { id: 'next', top: 450 }
  ]
  assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 300 }), 'section')
  assert.equal(
    findActiveHeading([{ ...headings[0] }, { id: 'section', top: 65 }, headings[2]], viewport),
    'title'
  )
})

test('nested headings follow their document order and scrolling back restores the parent', () => {
  const headings = [
    { id: 'parent', top: -150 },
    { id: 'child', top: -20 },
    { id: 'next', top: 300 }
  ]
  assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 300 }), 'child')
  assert.equal(
    findActiveHeading(
      [
        { id: 'parent', top: -50 },
        { id: 'child', top: 80 }
      ],
      viewport
    ),
    'parent'
  )
})

test('the short final section becomes current at the document bottom', () => {
  const headings = [
    { id: 'previous', top: -200 },
    { id: 'last', top: 500 }
  ]
  assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 1400 }), 'last')
  assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 1398.5 }), 'last')
  assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 1390 }), 'previous')
})

test('documents that fit the viewport keep the first heading current', () => {
  assert.equal(
    findActiveHeading(
      [
        { id: 'first', top: 80 },
        { id: 'last', top: 400 }
      ],
      { ...viewport, scrollHeight: 500 }
    ),
    'first'
  )
})

test('screen coordinates work at enlarged and reduced document zoom', () => {
  for (const scale of [0.5, 1, 2]) {
    const headings = [
      { id: 'first', top: 40 - 100 * scale },
      { id: 'second', top: 40 + 10 * scale },
      { id: 'third', top: 40 + 400 * scale }
    ]
    assert.equal(findActiveHeading(headings, { ...viewport, scrollTop: 200 }), 'second')
  }
})

test('missing headings and hidden viewports have no current location', () => {
  assert.equal(findActiveHeading([], viewport), null)
  assert.equal(findActiveHeading([{ id: 'title', top: 80 }], { ...viewport, height: 0 }), null)
})

test('async DOM bursts share one heading refresh; scrolling updates from measured positions; cleanup cancels work', () => {
  let effect,
    mutation,
    scroll,
    collections = 0,
    measurements = 0,
    nextId = 0
  const frames = new Map(),
    timers = new Map()
  const element = {
    id: 'title',
    getClientRects: () => [{}],
    getBoundingClientRect: () => {
      measurements++
      return { top: 80 }
    }
  }
  const { useActiveHeading } = loadTs(
    join(__dirname, '../src/renderer/src/headings/useActiveHeading.ts'),
    {
      react: {
        useState: () => [null, () => {}],
        useEffect: (callback) => {
          effect = callback
        }
      }
    },
    {
      MutationObserver: class {
        constructor(callback) {
          mutation = callback
        }
        observe() {}
        disconnect() {}
      },
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
      requestAnimationFrame(callback) {
        frames.set(++nextId, callback)
        return nextId
      },
      cancelAnimationFrame(id) {
        frames.delete(id)
      },
      setTimeout(callback) {
        timers.set(++nextId, callback)
        return nextId
      },
      clearTimeout(id) {
        timers.delete(id)
      }
    }
  )
  useActiveHeading({
    articleRef: {
      current: {
        querySelectorAll: () => {
          collections++
          return [element]
        }
      }
    },
    scrollRef: {
      current: {
        getBoundingClientRect: () => ({ top: 40 }),
        clientTop: 0,
        clientHeight: 600,
        scrollTop: 0,
        scrollHeight: 2000,
        addEventListener: (_name, callback) => {
          scroll = callback
        },
        removeEventListener() {}
      }
    },
    documentKey: 'large.md',
    headings: [{ id: 'title' }],
    zoom: 1,
    suspended: false
  })
  const cleanup = effect()
  const flushFrames = () => {
    const callbacks = [...frames.values()]
    frames.clear()
    callbacks.forEach((fn) => fn())
  }
  flushFrames()
  assert.equal(collections, 1)
  for (let i = 0; i < 250; i++) mutation()
  assert.equal(timers.size, 1)
  assert.equal(collections, 1, 'tokens do not force a full heading scan each time')
  scroll()
  assert.equal(frames.size, 1, 'scrolling still updates on the next frame')
  flushFrames()
  assert.equal(measurements, 1, 'scrolling reuses the measured positions')
  const [timer] = timers.values()
  timers.clear()
  timer()
  flushFrames()
  assert.equal(collections, 2)
  assert.equal(measurements, 2, 'a changed document is measured again')
  mutation()
  cleanup()
  assert.equal(timers.size, 0)
  assert.equal(frames.size, 0)
})
