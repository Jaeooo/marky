const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const load = (path) => loadTs(resolve('src/renderer/src', path))
const { snippetAt, groupOf, groupTops, visibleRows, ROW_HEIGHT, TITLE_HEIGHT } =
  load('search/match-list.ts')
const { pdfPageText, pdfSnippet } = load('pdf/pdf-page-text.ts')
const plain = (value) => JSON.parse(JSON.stringify(value))
const join = ({ before, match, after }) => `${before}[${match}]${after}`

test('a snippet keeps whole words before the match and puts everything on one line', () => {
  assert.equal(join(snippetAt('  one\n\n two  three', 8, 11)), 'one [two] three')
  const long = 'The measurements were taken at the same place every morning, so days compare.'
  const at = long.indexOf('morning')
  assert.equal(
    join(snippetAt(long, at, at + 7)),
    '…at the same place every [morning], so days compare.'
  )
  const solid = 'ㄱ'.repeat(60)
  assert.equal(snippetAt(solid, 50, 51).before.length, 29, 'no space to cut at')
  assert.equal(snippetAt('😀'.repeat(20) + 'x', 40, 41).before.length, 29)
  const emoji = snippetAt('a' + '😀'.repeat(20) + 'x', 41, 42).before
  assert.ok(!/^…[\udc00-\udfff]/.test(emoji), 'no half emoji')
})

test('a PDF snippet counts offsets as PDF.js does, without the line ends', () => {
  const page = pdfPageText({
    items: [
      { type: 'beginMarkedContent' },
      { str: 'first line', hasEOL: true },
      { str: 'second ', hasEOL: false },
      { str: 'part', hasEOL: true },
      { str: 'third', hasEOL: false }
    ]
  })
  assert.equal(page.text, 'first linesecond partthird')
  assert.equal(join(pdfSnippet(page, 0, 5)), '[first] line second part third')
  assert.equal(join(pdfSnippet(page, 6, 4)), 'first [line] second part third')
  assert.equal(join(pdfSnippet(page, 10, 6)), 'first line [second] part third')
  assert.equal(join(pdfSnippet(page, 17, 9)), 'first line second [part third]')
})

test('only the rows in view are drawn, with the title of their group', () => {
  const groups = [
    { first: 0, count: 2 },
    { page: 3, first: 2, count: 1000 },
    { page: 9, first: 1002, count: 1 }
  ]
  const tops = groupTops(groups)
  assert.deepEqual(plain(tops), [
    0,
    2 * ROW_HEIGHT + 4,
    1002 * ROW_HEIGHT + 4 + TITLE_HEIGHT,
    1003 * ROW_HEIGHT + 4 + 2 * TITLE_HEIGHT
  ])
  assert.deepEqual(
    [0, 1, 2, 1001, 1002].map((index) => groupOf(groups, index)),
    [0, 0, 1, 1, 2]
  )
  assert.deepEqual(plain(visibleRows(groups, tops, 0, 3 * ROW_HEIGHT)), [
    { group: 0, from: 0, to: 2 },
    { group: 1, from: 0, to: 1 }
  ])
  const middle = visibleRows(groups, tops, 500 * ROW_HEIGHT, 505 * ROW_HEIGHT)
  assert.equal(middle.length, 1)
  assert.ok(middle[0].to - middle[0].from <= 6)
  const end = visibleRows(groups, tops, tops[3] - 10, tops[3])
  assert.deepEqual(plain(end), [{ group: 2, from: 0, to: 1 }])
  assert.deepEqual(plain(visibleRows([], groupTops([]), 0, 300)), [])
})
