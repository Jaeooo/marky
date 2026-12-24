const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { lineFrom, pieceFrom, runAround, titleLine } = loadTs(
  resolve('src/renderer/src/landing/lines.ts')
)
const { leaveBy, linkLeftBy } = loadTs(resolve('src/renderer/src/landing/left.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))
const box = (left, top, width, height = 20) => ({
  left,
  top,
  right: left + width,
  bottom: top + height
})

test('a line is all of its pieces, raised ones too, and not the next line', () => {
  const text = [box(0, 0, 90), box(0, 30, 40), box(40, 26, 10, 12), box(50, 30, 30), box(0, 60, 90)]
  assert.deepEqual(plain(lineFrom(text, 12)), { left: 0, top: 26, right: 80, bottom: 50 })
  assert.deepEqual(plain(lineFrom(text)), box(0, 0, 90))
  assert.equal(lineFrom(text, 90), null)
})

test('a place on a PDF page means the next line in its own column', () => {
  const left = [box(50, 100, 200), box(50, 140, 200)]
  const right = [box(300, 110, 200), box(300, 150, 200)]
  const pieces = [...left, ...right]
  assert.equal(pieceFrom(pieces, { x: 50, y: 95 }, 200), left[0])
  assert.equal(pieceFrom(pieces, { x: 298, y: 95 }, 200), right[0])
  assert.equal(pieceFrom(pieces, { x: 298, y: 125 }, 200), right[1])
  // Below the last line, and above a picture.
  assert.equal(pieceFrom(pieces, { x: 50, y: 400 }, 200), undefined)
  assert.equal(pieceFrom([box(50, 500, 200)], { x: 50, y: 100 }, 120), undefined)
})

test('a line of a PDF goes on over spaces between words and ends at the next column', () => {
  const line = [box(50, 100, 40), box(95, 100, 60), box(160, 100, 30), box(300, 100, 90)]
  assert.deepEqual(plain(runAround(line[1], line)), box(50, 100, 140))
  assert.deepEqual(plain(runAround(line[3], line)), box(300, 100, 90))
})

test('the heading of an outline entry is found with its number and before its repeats', () => {
  const of = (...lines) => lines.map(([text, height]) => ({ text, height }))
  assert.equal(
    titleLine(of(['Early Work', 8], ['2.1  Early work', 14], ['Text', 10]), 'Early Work'),
    1
  )
  assert.equal(titleLine(of(['As early work has shown us before', 10]), 'Early work'), -1)
  assert.equal(
    titleLine(of(['A long title that goes', 14], ['on', 14]), 'A long title that goes on'),
    0
  )
  assert.equal(titleLine(of(['', 10], ['a', 10]), 'A title'), -1)
  assert.equal(titleLine(of(['Text', 10]), ''), -1)
})

test('back finds the link the reader left by, the latest one from a place', () => {
  const at = (scrollTop, page) => ({ zoom: 1, scrollTop, scrollLeft: 0, page })
  leaveBy('/a.md', at(100), 3)
  leaveBy('/a.md', at(100.5), 4)
  leaveBy('/a.pdf', at(100, 2), 5)
  assert.equal(linkLeftBy('/a.md', at(100)), 4)
  assert.equal(linkLeftBy('/a.md', at(300)), null)
  assert.equal(linkLeftBy('/a.md', { ...at(100), zoom: 1.5 }), null)
  assert.equal(linkLeftBy('/a.pdf', at(100, 2)), 5)
  assert.equal(linkLeftBy('/a.pdf', at(100, 3)), null)
})
