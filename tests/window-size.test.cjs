const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { windowBounds, normalizeSavedWindow } = loadTs(resolve('src/main/window-size.ts'))
// The loader runs modules in their own realm; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value))
const bounds = (...args) => plain(windowBounds(...args))

const laptop = { x: 0, y: 0, width: 1707, height: 1067 }
const qhd = { x: 0, y: 0, width: 2560, height: 1400 }
const tiny = { x: 0, y: 0, width: 800, height: 560 }

test('presets take a share of the work area, clamped and centered', () => {
  assert.deepEqual(bounds('medium', laptop, [laptop]).bounds, {
    x: 214,
    y: 80,
    width: 1280,
    height: 907
  })
  // Large screens stop at the medium ceiling instead of filling the monitor.
  assert.equal(bounds('medium', qhd, [qhd]).bounds.width, 1440)
  assert.equal(bounds('medium', qhd, [qhd]).bounds.height, 1000)
  // Large has no ceiling.
  assert.equal(bounds('large', qhd, [qhd]).bounds.width, 2304)
  // Full is Medium's bounds, maximized.
  assert.deepEqual(bounds('full', laptop, [laptop]), {
    ...bounds('medium', laptop, [laptop]),
    maximized: true
  })
  // Never bigger than the screen, even past the floor.
  const small = bounds('medium', tiny, [tiny]).bounds
  assert.deepEqual([small.width, small.height], [800, 560])
})

test('remember reuses saved bounds on screen and falls back to medium otherwise', () => {
  const saved = { x: 100, y: 50, width: 1000, height: 700, maximized: true }
  assert.deepEqual(bounds('remember', laptop, [laptop], saved), {
    bounds: { x: 100, y: 50, width: 1000, height: 700 },
    maximized: true
  })
  const medium = bounds('medium', laptop, [laptop])
  assert.deepEqual(bounds('remember', laptop, [laptop], { ...saved, x: 5000 }), medium)
  assert.deepEqual(bounds('remember', laptop, [laptop], null), medium)
  // A preset ignores what was saved.
  assert.equal(bounds('small', laptop, [laptop], saved).maximized, false)
})

test('saved window file is validated', () => {
  assert.deepEqual(plain(normalizeSavedWindow({ x: 1, y: 2, width: 800, height: 600 })), {
    x: 1,
    y: 2,
    width: 800,
    height: 600,
    maximized: false
  })
  const bad = [
    null,
    'x',
    { x: 1, y: 2, width: 'a', height: 600 },
    { x: 0, y: 0, width: 10, height: 10 }
  ]
  for (const value of bad) assert.equal(normalizeSavedWindow(value), null)
})

test('home screen opens compact and centered, never past the screen', () => {
  const { homeBounds } = loadTs(resolve('src/main/window-size.ts'))
  assert.deepEqual(plain(homeBounds(laptop)), { x: 354, y: 164, width: 1000, height: 740 })
  assert.deepEqual(plain(homeBounds(tiny)), { x: 0, y: 0, width: 800, height: 560 })
})
