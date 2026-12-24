const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const {
  readingMinutes,
  shownMinutes,
  shownPercent,
  scrolledPart,
  readingLine,
  sumBlocks,
  minutesAbove,
  samplePages
} = loadTs(resolve('src/renderer/src/progress/reading-time.ts'))
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual}`)

test('Korean is counted by characters, English by words, and both in one text', () => {
  near(readingMinutes('가'.repeat(590)), 1)
  near(readingMinutes('가 나, 다.\n'), 3 / 590)
  near(readingMinutes('word '.repeat(238)), 1)
  near(readingMinutes("It's 12 o’clock — done…"), 4 / 238)
  near(readingMinutes('API를 café'), 1 / 590 + 2 / 238)
  assert.equal(readingMinutes(' \n—()…'), 0)
})

test('minutes are shown in steps that grow with the time', () => {
  assert.deepEqual(
    [0.1, 1.4, 9.4, 12, 13, 58, 70, 80].map((m) => shownMinutes(m)),
    [1, 1, 9, 10, 15, 60, 60, 90]
  )
})

test('scrolling to and fro over a limit keeps the number that is shown', () => {
  let shown = shownMinutes(12.6)
  for (const left of [12.4, 12.6, 12.3, 12.7]) shown = shownMinutes(left, shown)
  assert.equal(shown, 15)
  assert.equal(shownMinutes(11, shown), 10)
  assert.equal(shownMinutes(9, 10), 9)
})

test('100 percent is only the very end', () => {
  assert.deepEqual([0, 0.004, 0.5, 0.999, 1].map(shownPercent), [0, 0, 50, 99, 100])
})

test('the scroll is at its end a fraction of a pixel early, and nowhere without a scroll', () => {
  assert.equal(scrolledPart({ scrollTop: 799.2, scrollHeight: 1000, clientHeight: 200 }), 1)
  assert.equal(scrolledPart({ scrollTop: 400, scrollHeight: 1000, clientHeight: 200 }), 0.5)
  assert.equal(scrolledPart({ scrollTop: 0, scrollHeight: 200, clientHeight: 200 }), undefined)
  assert.deepEqual([readingLine(0, 200, 0), readingLine(800, 200, 1)], [0, 1000])
})

test('the text above a line includes the read part of the block it crosses', () => {
  const blocks = sumBlocks([10, 110, 300], [100, 200, 400], [1, 2, 4])
  assert.equal(blocks.total, 7)
  assert.deepEqual(
    [0, 10, 55, 105, 155, 250, 350, 900].map((y) => minutesAbove(blocks, y)),
    [0, 0, 0.5, 1, 2, 3, 5, 7]
  )
  assert.equal(minutesAbove(sumBlocks([], [], []), 5), 0)
})

test('all pages of a small PDF are read, and 40 even ones of a big PDF', () => {
  assert.deepEqual([...samplePages(3)], [1, 2, 3])
  const pages = samplePages(601)
  assert.equal(new Set(pages).size, 40)
  assert.ok(pages[0] >= 1 && pages[0] < 15 && pages[39] > 587 && pages[39] <= 601)
})
