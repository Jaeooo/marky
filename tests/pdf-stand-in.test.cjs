const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { standInTransform } = loadTs(resolve('src/renderer/src/pdf/stand-in.ts'))

test('no transform when nothing changed', () => {
  assert.equal(standInTransform(1, 800, 1000, 0), '')
})

test('a box still centered only scales', () => {
  assert.equal(standInTransform(0.9, 800, 1000, 0), 'translateX(0px) scale(0.9)')
})

test('a box wider than the narrowed area moves back to the middle', () => {
  // 1000 px box in an 800 px area: pinned left, its center 100 px right of the area's.
  assert.equal(standInTransform(0.8, 1000, 800, 0), 'translateX(-100px) scale(0.8)')
  // With 24 px padding the box sits 24 px in from the wrapper's left edge.
  assert.equal(standInTransform(0.75, 952, 800, 24), 'translateX(-100px) scale(0.75)')
})

test('zoomed pages wider than the area keep their place', () => {
  assert.equal(standInTransform(0.95, 2000, 800, 0), 'translateX(0px) scale(0.95)')
})
