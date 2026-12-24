const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { edgeWatcher } = loadTs(resolve('src/main/window-edge.ts'))
const SIZE = { width: 1000, height: 700 }
const REACH = { bars: 114, sidebar: 244 }

/** A mouse that rests at each place for some looks; what shows after each rest. */
function rests(places) {
  const watch = edgeWatcher()
  return places.map(([at, looks = 8]) => {
    let shown
    for (let i = 0; i < looks; i++) shown = watch(at && { x: at[0], y: at[1] }, SIZE, REACH)
    return shown
  })
}
const MIDDLE = [500, 400]

test('the mouse brings up the bars at the top edge and the sidebar at the left one', () => {
  assert.deepEqual(rests([[MIDDLE], [[500, 0]], [MIDDLE], [[0, 400]], [MIDDLE]]), [
    null,
    'bars',
    null,
    'sidebar',
    null
  ])
})

test('they stay while the mouse is on them, on the border of the window or gone for a moment', () => {
  assert.deepEqual(rests([[MIDDLE], [[500, 2]], [[500, 110]], [[500, -5]], [MIDDLE, 2]]), [
    null,
    'bars',
    'bars',
    'bars',
    'bars'
  ])
  assert.deepEqual(rests([[MIDDLE], [[1, 400]], [[230, 650]], [[230, 0]]]), [
    null,
    'sidebar',
    'sidebar',
    'bars'
  ])
})

test('passing an edge, or resting there since before, shows nothing', () => {
  assert.deepEqual(rests([[MIDDLE], [[500, 0], 1], [MIDDLE]]), [null, null, null])
  assert.deepEqual(rests([[[500, 0]], [MIDDLE], [[500, 0]]]), [null, null, 'bars'])
})

test('a mouse outside the window, or a window behind others, hides them', () => {
  assert.deepEqual(rests([[MIDDLE], [[500, 0]], [[500, -30]]]), [null, 'bars', null])
  assert.deepEqual(rests([[MIDDLE], [[500, 0]], [null]]), [null, 'bars', null])
})
