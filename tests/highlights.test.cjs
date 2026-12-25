const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { Highlights } = loadTs(resolve('src/main/highlights.ts'), { crypto: require('node:crypto') })
const { locateHighlight, normalizeNewHighlight } = loadTs(resolve('src/shared/highlight.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

test('a repeated phrase is found where its surroundings match', () => {
  const content = 'the cat sat. the cat ran. the cat hid.'
  const second = { text: 'the cat', prefix: 'sat. ', suffix: ' ran.' }
  assert.equal(locateHighlight(content, second), content.indexOf('the cat ran'))
  assert.equal(locateHighlight(content, { text: 'the cat', prefix: '', suffix: ' hid.' }), 26)
  assert.equal(locateHighlight(content, { text: 'gone', prefix: '', suffix: '' }), -1)
})

test('highlight input is validated', () => {
  assert.equal(normalizeNewHighlight({ text: '  ', prefix: '', suffix: '' }), null)
  assert.equal(normalizeNewHighlight({ text: 'x'.repeat(10_001), prefix: '', suffix: '' }), null)
  assert.equal(normalizeNewHighlight({ text: 'ok', prefix: 1, suffix: '' }), null)
  assert.deepEqual(
    plain(normalizeNewHighlight({ text: 'ok', prefix: 'a', suffix: 'b', extra: 1 })),
    {
      text: 'ok',
      prefix: 'a',
      suffix: 'b'
    }
  )
})

test('a PDF highlight keeps its page, and the list is in reading order', () => {
  const { byPlace } = loadTs(resolve('src/shared/highlight.ts'))
  const fields = { text: 'ok', prefix: '', suffix: '', page: 3, start: 7 }
  assert.deepEqual(plain(normalizeNewHighlight(fields)), fields)
  assert.equal(normalizeNewHighlight({ ...fields, page: 0 }).page, undefined)
  const list = [
    { id: 'c', page: 2, start: 1, createdAt: 1 },
    { id: 'b', page: 1, start: 9, createdAt: 2 },
    { id: 'a', page: 1, start: 3, createdAt: 3 }
  ]
  assert.equal(
    list
      .sort(byPlace)
      .map((item) => item.id)
      .join(''),
    'abc'
  )
})

test('adds and removes per file and survives a restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-highlights-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = join(dir, 'highlights.json')
  const highlights = new Highlights(store)
  highlights.add('/a.md', { text: 'one', prefix: '', suffix: '' })
  highlights.add('/a.md', { text: 'two', prefix: '', suffix: '' })
  highlights.add('/b.md', { text: 'other', prefix: '', suffix: '' })
  const reloaded = new Highlights(store)
  assert.deepEqual(plain(reloaded.list('/a.md').map((h) => h.text)), ['one', 'two'])
  reloaded.remove('/a.md', reloaded.list('/a.md')[0].id)
  assert.deepEqual(plain(new Highlights(store).list('/a.md').map((h) => h.text)), ['two'])
  assert.deepEqual(plain(new Highlights(store).list('/b.md').map((h) => h.text)), ['other'])
})

test('a color is kept; yellow and unknown colors are written as before there were colors', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-highlights-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fields = { text: 'ok', prefix: '', suffix: '' }
  assert.deepEqual(plain(normalizeNewHighlight({ ...fields, color: 'yellow' })), fields)
  assert.deepEqual(plain(normalizeNewHighlight({ ...fields, color: 'red' })), fields)
  const store = join(dir, 'highlights.json')
  const highlights = new Highlights(store)
  highlights.add('/a.md', fields)
  highlights.add('/a.md', { ...fields, color: 'green' })
  const colors = () => plain(new Highlights(store).list('/a.md').map((h) => h.color ?? null))
  assert.deepEqual(colors(), [null, 'green'])
  const [first, second] = highlights.list('/a.md')
  highlights.setColor('/a.md', first.id, 'pink')
  highlights.setColor('/a.md', second.id, 'yellow')
  highlights.setColor('/a.md', 'gone', 'blue')
  assert.deepEqual(colors(), ['pink', null])
  assert.equal('color' in highlights.list('/a.md')[1], false)
})

test('of overlapping colors the shorter mark shows whole and the other one around it', () => {
  const { byLayer, visibleParts } = loadTs(resolve('src/renderer/src/highlights/layers.ts'))
  const mark = (start, end, color, createdAt = 0) => ({
    highlight: { color, createdAt },
    start,
    end
  })
  const parts = (...marks) => {
    const placed = marks.sort(byLayer)
    return plain(placed.map((_, at) => visibleParts(placed, at)))
  }
  assert.deepEqual(parts(mark(0, 20), mark(5, 8, 'green')), [
    [[5, 8]],
    [
      [0, 5],
      [8, 20]
    ]
  ])
  // Over its end, over two others, and beside another one.
  assert.deepEqual(parts(mark(0, 10), mark(6, 30, 'blue')), [[[0, 10]], [[10, 30]]])
  assert.deepEqual(parts(mark(0, 4), mark(3, 9, 'pink'), mark(4, 12, 'blue')), [
    [[0, 4]],
    [[4, 9]],
    [[9, 12]]
  ])
  assert.deepEqual(parts(mark(0, 4), mark(4, 9, 'pink')), [[[0, 4]], [[4, 9]]])
  // The same color needs no cut; of the same words the newer one shows.
  assert.deepEqual(parts(mark(0, 4), mark(2, 9)), [[[0, 4]], [[2, 9]]])
  assert.deepEqual(parts(mark(0, 4, 'blue', 1), mark(0, 4, 'pink', 2)), [[[0, 4]], []])
})

test('a highlight over a selection leaves out the white space at its ends', () => {
  const { highlightOver } = loadTs(resolve('src/renderer/src/highlights/marks.ts'))
  const index = { content: 'one\n two words \nthree', nodes: [], starts: [] }
  assert.deepEqual(plain(highlightOver(index, 3, 16)), {
    text: 'two words',
    prefix: 'one\n ',
    suffix: ' \nthree',
    start: 5
  })
  assert.equal(highlightOver(index, 3, 5), null)
  assert.equal(highlightOver(index, -1, 5), null)
})

test('the last letter of a highlight counts on both of its halves', () => {
  const globals = { Node: { TEXT_NODE: 3 } }
  const { highlightAt } = loadTs(resolve('src/renderer/src/highlights/marks.ts'), {}, globals)
  const node = { nodeType: 3 }
  const index = { content: 'abcdef', nodes: [node], starts: [0] }
  // Letters 10 pixels wide; the highlight is "bcd".
  const at = (x) => {
    const startOffset = Math.round(x / 10)
    const getBoundingClientRect = () => ({ left: startOffset * 10 })
    const caret = { startContainer: node, startOffset, getBoundingClientRect }
    return Boolean(highlightAt(index, [{ start: 1, end: 4 }], caret, x))
  }
  assert.deepEqual([7, 12, 32, 38, 42].map(at), [false, true, true, true, false])
})
