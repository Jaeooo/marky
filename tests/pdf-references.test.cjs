const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const references = loadTs(resolve('src/renderer/src/pdf/references.ts'))
const { linesOf, captionsIn, captionFinder } = loadTs(resolve('src/renderer/src/pdf/captions.ts'), {
  './references': references,
  './viewport': { pageViewport: (page) => page.viewport }
})
const found = (text) =>
  Array.from(
    references.referencesIn(text),
    (r) => `${r.kind} ${r.number} [${text.slice(r.start, r.end)}]`
  )

test('references are read in the forms that papers and reports use', () => {
  const forms = {
    'see Figure 3 for': 'figure 3 [Figure 3]',
    '(Fig. 3a)': 'figure 3 [Fig. 3a]',
    'Fig.\u00a02.1(b) shows': 'figure 2.1 [Fig.\u00a02.1(b)]',
    'in TABLE II.': 'table II [TABLE II]',
    'Table A.1,': 'table A1 [Table A.1]',
    'by Eq. (2) and': 'equation 2 [Eq. (2)]',
    'equation 4.': 'equation 4 [equation 4]',
    '흐름은 그림 1과 같다': 'figure 1 [그림 1]',
    '<표 2-1>에서': 'table 2.1 [표 2-1]',
    '식 (1)과 같습니다': 'equation 1 [식 (1)]'
  }
  for (const [text, expected] of Object.entries(forms)) assert.deepEqual(found(text), [expected])
  assert.deepEqual(found('Figs. 3 and 4'), ['figure 3 [Figs. 3]', 'figure 4 [4]'])
  assert.deepEqual(found('Figures 3–5'), ['figure 3 [Figures 3]', 'figure 5 [5]'])
})

test('other words, amounts and other documents are no references', () => {
  for (const text of [
    'config 3',
    '목표 1',
    '방식 (2)',
    '그림 3장',
    '표 2개',
    'the table. 3 samples',
    'Table 2015',
    'Figure 3rd',
    'Supplementary Figure 3',
    'Figure 3 of [12]'
  ])
    assert.deepEqual(found(text), [], text)
})

/** Text of 10 points, 5 a letter, on a page 600 × 800 with y down. */
const line = (text, left, y, size = 10) => ({
  text,
  left,
  right: left + (text.length * size) / 2,
  y,
  size
})
const body = (y, left = 50) => line('x'.repeat(100), left, y)
const names = (lines) =>
  Array.from(captionsIn(lines), (c) => `${c.kind} ${c.number}${c.unsure ? '?' : ''}`)

test('pieces of text become lines, and columns stay apart', () => {
  const item = (str, x, y, width) => ({
    str,
    transform: [10, 0, 0, 10, x, y],
    width,
    height: 10
  })
  const lines = linesOf(
    [
      item('right', 300, 700, 25),
      item('그림', 50, 700, 20),
      item(' ', 70, 700, 3),
      item('3', 73, 700.5, 5),
      { type: 'beginMarkedContent' },
      { ...item('margin', 20, 400, 30), transform: [0, 10, -10, 0, 20, 400] }
    ],
    [1, 0, 0, -1, 0, 800]
  )
  assert.deepEqual(
    Array.from(lines, (l) => [l.text, l.left, l.right]),
    [
      ['그림 3', 50, 78],
      ['right', 300, 325]
    ]
  )
})

test('a caption starts its line, and a sentence that does is none', () => {
  for (const text of [
    'Figure 4: Waves',
    '그림 4. 물결',
    '[그림 4] 물결',
    'Fig. 4 Waves',
    'FIGURE 4'
  ])
    assert.deepEqual(names([body(100), line(text, 50, 300)]), ['figure 4'], text)
  for (const text of [
    'As Figure 4 shows',
    'Figure 4 shows the waves',
    '그림 4는 물결이다',
    '<그림 4>의 물결',
    'Figure 4: Waves . . . . . 12'
  ])
    assert.deepEqual(names([body(100), line(text, 50, 300)]), [], text)
  // "… as seen in / Figure 4. Then …" in a paragraph.
  assert.deepEqual(names([body(100), body(114), line('Figure 4. Then', 50, 128), body(142)]), [
    'figure 4?'
  ])
  // A list of figures.
  assert.deepEqual(
    names([
      line('Figure 1: Waves', 50, 100),
      line('9', 500, 100),
      line('Table 1: A', 50, 200),
      line('Table 2: B', 50, 215)
    ]),
    []
  )
})

test('the part to see is the figure above its caption, and the table below', () => {
  const [figure] = captionsIn([
    body(100),
    line('axis', 200, 200),
    line('Figure 1: A', 200, 300),
    body(340)
  ])
  assert.deepEqual([figure.top, figure.bottom, figure.end], [105, 310, 'bottom'])
  const [table] = captionsIn([
    body(100),
    line('Table 1: A', 200, 140),
    line('cell', 200, 160),
    body(300)
  ])
  assert.deepEqual([table.top, table.bottom, table.end], [124, 288, 'top'])
  // Text right above the caption, and room below it: the figure is there.
  const [below] = captionsIn([body(100), line('Figure 1: A', 200, 125), body(400)])
  assert.deepEqual([below.top, below.end], [109, 'top'])
})

test('an equation number stands alone at the right end of a line', () => {
  const text = [body(100), body(114)]
  assert.deepEqual(names([...text, line('E = mc', 250, 150), line('(2)', 535, 150)]), [
    'equation 2'
  ])
  assert.deepEqual(names([...text, line('(2)', 50, 150), line('an item', 75, 150)]), [])
  assert.deepEqual(names([...text, line('0.4', 480, 150), line('(2)', 535, 150)]), [])
})

/** A document whose pages are lists of [text, x, y], and the pages that were read. */
function documentOf(pages) {
  const reads = []
  return {
    reads,
    numPages: pages.length,
    getPage: async (number) => ({
      viewport: { transform: [1, 0, 0, -1, 0, 800], convertToPdfPoint: (x, y) => [x, 800 - y] },
      getTextContent: async () => {
        reads.push(number)
        if (!pages[number - 1]) throw new Error('damaged')
        return {
          items: pages[number - 1].map(([str, x, y]) => ({
            str,
            transform: [10, 0, 0, 10, x, y],
            width: str.length * 5,
            height: 10
          }))
        }
      }
    })
  }
}
const reference = (page, text = 'Figure3shows') => ({ kind: 'figure', number: '3', page, text })
const always = () => true

test('the closest pages are read first, once, and no more than needed', async () => {
  const doc = documentOf([[], null, [], [['Figure 3: A', 50, 400]], [], []])
  const finder = captionFinder(doc)
  const from = reference(3)
  assert.equal(finder.known(from), undefined)
  const link = await finder.find(from, always)
  assert.equal(link.dest[0], 3)
  assert.equal(finder.known(from), link)
  assert.deepEqual(doc.reads, [3, 4])
  await finder.find(reference(1), always)
  assert.deepEqual(doc.reads, [3, 4, 1, 2])
})

test('reading stops when nobody waits, and what is not there leads nowhere', async () => {
  const doc = documentOf([[], [], [], []])
  const finder = captionFinder(doc)
  let steps = 0
  assert.equal(await finder.find(reference(1), () => ++steps <= 2), undefined)
  assert.deepEqual(doc.reads, [1, 2])
  assert.equal(await finder.find(reference(1), always), null)
  assert.deepEqual(doc.reads, [1, 2, 3, 4])
})

test('a caption does not lead to itself, and a sure one wins over a closer sentence', async () => {
  const paragraph = [
    ['x'.repeat(100), 50, 500],
    ['x'.repeat(100), 50, 486],
    ['Figure 3. Then', 50, 472]
  ]
  const finder = captionFinder(documentOf([paragraph, [], [['Figure 3: A', 50, 400]]]))
  assert.equal(await finder.find(reference(3, 'Figure3:A'), always), null)
  assert.equal((await finder.find(reference(1), always)).dest[0], 2)
  assert.equal((await finder.find(reference(1, 'Figure3.Then'), always)).dest[0], 2)
})
