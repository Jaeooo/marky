const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { pageLines, bodyText, guessHeadings, numberDepth } = loadTs(
  resolve('src/renderer/src/pdf/heading-guess.ts')
)

const HEIGHT = 800
/** pdf.js gives the page's own units, up from the bottom; the view turns them over. */
const VIEW = [1, 0, 0, -1, 0, HEIGHT]
const text = (
  str,
  y,
  { size = 10, x = 50, font = 'body', width = str.length * size * 0.5 } = {}
) => ({
  str,
  transform: [size, 0, 0, size, x, HEIGHT - y],
  width,
  height: size,
  fontName: font,
  hasEOL: true
})
const SENTENCE = 'The water moved slowly along the shore and nobody spoke for a while'
const paragraph = (y, lines = 5) =>
  Array.from({ length: lines }, (_, i) => text(`${SENTENCE} ${'abcdefgh'[i]}`, y + i * 14))
const guess = (pages) => {
  const read = pages.map((items) => ({ height: HEIGHT, lines: pageLines(items, VIEW) }))
  const body = bodyText(read)
  if (!body) return []
  const steps = guessHeadings(read, body, (font) => font === 'bold')
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}
const outline = (pages) => guess(pages).map(({ text, level, page }) => `${page} ${level} ${text}`)

test('sizes give the levels, and each heading knows its place', () => {
  const pages = [
    [
      text('Waves', 60, { size: 20 }),
      ...paragraph(100),
      text('Place', 200, { size: 14 }),
      ...paragraph(225)
    ],
    [
      text('Wind', 60, { size: 20 }),
      ...paragraph(100),
      text('Tools', 200, { size: 14 }),
      ...paragraph(225)
    ]
  ]
  assert.deepEqual([...outline(pages)], ['1 1 Waves', '1 2 Place', '2 1 Wind', '2 2 Tools'])
  const { at } = guess(pages)[1]
  assert.deepEqual({ ...at }, { x: 50, y: HEIGHT - 200 + 0.9 * 14 })
})

test('bold text of the body size counts, and its numbers give the levels', () => {
  const bold = { font: 'bold' }
  const page = [
    text('1 Introduction', 60, bold),
    ...paragraph(82),
    text('1.1 Place', 170, bold),
    ...paragraph(192),
    text('Note.', 280, bold),
    text('2. Method', 300, bold),
    ...paragraph(322),
    text('1.2 Same size but not bold', 420),
    ...paragraph(442)
  ]
  assert.deepEqual([...outline([page])], ['1 1 1 Introduction', '1 2 1.1 Place', '1 1 2. Method'])
})

test('a title over two lines is one entry, and a label joins the title below it', () => {
  const page = [
    text('Chapter 4', 60, { size: 14 }),
    text('A long title about the waves', 90, { size: 20 }),
    text('that needs a second line', 114, { size: 20 }),
    ...paragraph(150),
    text('Results', 260, { size: 14 }),
    ...paragraph(285),
    text('Outlook', 380, { size: 14 }),
    ...paragraph(405)
  ]
  assert.deepEqual(
    [...outline([page])],
    [
      '1 1 Chapter 4 A long title about the waves that needs a second line',
      '1 2 Results',
      '1 2 Outlook'
    ]
  )
})

test('captions, table rows, contents lines, page numbers and running heads are left out', () => {
  const page = (n) => [
    text('The Book of Waves', 30, { size: 12 }),
    text(String(n), 780, { size: 14 }),
    text(`Part ${n} of the report`, 60, { size: 20 }),
    ...paragraph(100),
    text(`Figure ${n}. Waves`, 200, { size: 14 }),
    ...paragraph(225),
    text('Depth', 330, { size: 14 }),
    text('Spacing', 330, { size: 14, x: 200 }),
    ...paragraph(355),
    text('Method . . . . . . . 12', 460, { size: 14 }),
    ...paragraph(485)
  ]
  assert.deepEqual(
    [...outline([1, 2, 3].map(page))],
    [1, 2, 3].map((n) => `${n} 1 Part ${n} of the report`)
  )
})

test('chapters that say so need no larger letters', () => {
  const chapter = (n, y) => [text(`제${n}장 총칙`, y), ...paragraph(y + 30)]
  assert.deepEqual(
    [...outline([[...paragraph(20), ...chapter(1, 120), ...chapter(2, 250), ...chapter(3, 380)]])],
    ['1 1 제1장 총칙', '1 1 제2장 총칙', '1 1 제3장 총칙']
  )
})

test('nothing rather than nonsense', () => {
  assert.deepEqual([...outline([[]])], [])
  assert.deepEqual([...outline([paragraph(60, 8), paragraph(60, 8)])], [])
  // Two headings are no outline.
  const two = [text('One', 60, { size: 20 }), ...paragraph(100), text('Two', 200, { size: 20 })]
  assert.deepEqual([...outline([[...two, ...paragraph(230)]])], [])
  // A poster: large words everywhere.
  const poster = Array.from({ length: 30 }, (_, i) =>
    text(`Word number ${'abcdefghijklmnopqrstuvwxyzabcd'[i]}`, 40 + i * 25, { size: 14 })
  )
  assert.deepEqual([...outline([[...poster, ...paragraph(780, 8), ...paragraph(900, 8)]])], [])
})

test('one line from many pieces, with the spaces Chromium writes as zero characters', () => {
  const items = [
    text('물', 60, { width: 10 }),
    text('결', 60, { x: 60, width: 10 }),
    text('\u0000', 60, { x: 70, width: 3 }),
    text('무늬', 60, { x: 73, width: 20 }),
    { type: 'beginMarkedContent' }
  ]
  assert.deepEqual(
    [...pageLines(items, VIEW)].map((line) => line.text),
    ['물결 무늬']
  )
  // Text up the side of the page is no line of it.
  const side = { ...text('arXiv', 300), transform: [0, 20, -20, 0, 30, 300] }
  assert.equal(pageLines([side], VIEW).length, 0)
})

test('numbers tell the depth', () => {
  const depths = {
    '1. One': 1,
    '1.2 Two': 2,
    '1.2.3 Three': 3,
    'Ⅱ. 방법': 1,
    'IV. RESULTS': 1,
    'A.1 Tables': 2,
    '제2편 관찰': 0,
    '제 3 장 결과': 1,
    'Chapter 4': 1,
    '2026 report': null,
    Introduction: null,
    '3장에서는 다룬다': null
  }
  for (const [text, depth] of Object.entries(depths)) assert.equal(numberDepth(text), depth, text)
})
