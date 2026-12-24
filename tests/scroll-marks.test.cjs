const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const load = (path) => loadTs(resolve('src/renderer/src', path))
const { markedRows, marksPath } = load('search/scroll-marks.ts')
const { pageText, matchPlaces } = load('pdf/match-places.ts')

test('every marked row comes once, in order', () => {
  const rows = [40, 3, 3, 90, 41]
  assert.deepEqual(Array.from(markedRows(5, (i) => rows[i])), [3, 40, 41, 90])
  assert.deepEqual(Array.from(markedRows(0, () => 0, true)), [])
})

test('thousands of matches need only about as many slow reads as there are pixels', () => {
  const count = 100000
  const track = 700
  let reads = 0
  const rowOf = (i) => {
    reads++
    return Math.floor((i / count) * track)
  }
  const rows = markedRows(count, rowOf, true)
  assert.ok(reads < track * 3, String(reads))
  // Marks are two pixels high, so no more than every other row may be missing.
  for (let row = 0; row < track - 1; row++)
    assert.ok(rows.includes(row) || rows.includes(row - 1), row)
  // A gap without matches stays empty.
  const gap = markedRows(1000, (i) => (i < 500 ? 10 : 600), true)
  assert.deepEqual(Array.from(gap), [10, 600])
})

test('marks that touch become one box', () => {
  assert.equal(marksPath([3, 4, 6, 20], 10), 'M0 3h10v5h-10zM0 20h10v2h-10z')
  assert.equal(marksPath([], 10), '')
  const many = Array.from({ length: 20 }, (_, i) => i)
  assert.equal(marksPath(many, 10), 'M0 0h3v21h-3zM7 0h3v21h-3z', 'the thumb shows between')
})

/** A page of 600 × 800 whose viewport may show only a part, or stand on its side. */
const page = (rotation = 0) => ({
  userUnit: 1,
  getViewport: () => new Viewport({ viewBox: [0, 0, 600, 800], rotation })
})
class Viewport {
  constructor({ viewBox, rotation }) {
    const [left, bottom, right, top] = viewBox
    this.rotation = rotation
    this.height = rotation ? right - left : top - bottom
    this.convertToViewportPoint = (x, y) =>
      rotation ? [y - bottom, x - left] : [x - left, top - y]
  }
}
const items = [
  { type: 'beginMarkedContent' },
  { str: 'first ', transform: [12, 0, 0, 12, 60, 796] },
  { str: '', transform: [0, 0, 0, 0, 0, 0] },
  { str: 'second', transform: [12, 0, 0, 12, 150, 396] },
  { str: 'third', transform: [12, 0, 0, 12, 300, 196] }
]

test('a match is as far down the page as the piece of text it starts in', () => {
  const text = pageText(page(), { items })
  const places = (starts, box) => Array.from(matchPlaces(text, starts, box))
  assert.deepEqual(places([0, 5, 6, 11, 12, 16]), [0, 0, 0.5, 0.5, 0.75, 0.75])
  assert.deepEqual(places([6, 12], [0, 200, 600, 600]), [0.5, 1], 'margins cut off')
  assert.deepEqual(Array.from(matchPlaces(pageText(page(90), { items }), [6])), [0.25], 'turned')
})
