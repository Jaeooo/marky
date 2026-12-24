const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { findPage, pageName, pageNameAndPlace, pagePlace, usefulPageLabels, widestPages } = loadTs(
  resolve('src/shared/page-labels.ts')
)
const { Bookmarks } = loadTs(resolve('src/main/bookmarks.ts'), {
  crypto: require('node:crypto')
})
const plain = (value) => JSON.parse(JSON.stringify(value))

const book = ['Cover', '', 'i', 'ii', '1', '2', '3', 'A-1', 'I']

test('labels that say nothing new count as none', () => {
  assert.equal(usefulPageLabels(null), null)
  assert.equal(usefulPageLabels([]), null)
  assert.equal(usefulPageLabels(['1', '2', '3']), null)
  assert.equal(usefulPageLabels(['', '', '']), null)
  assert.equal(usefulPageLabels(['1', '', ' 3 ']), null)
  assert.deepEqual(plain(usefulPageLabels(['i', '1'])), ['i', '1'])
})

test('odd labels are tidied', () => {
  const [long, spaced] = usefulPageLabels(['x'.repeat(5000), ' Back\n cover '])
  assert.equal(long.length, 60)
  assert.equal(spaced, 'Back cover')
})

test('a page is named by its label, or by its place without one', () => {
  assert.equal(pageName(book, 3), 'i')
  assert.equal(pageName(book, 2), '2')
  assert.equal(pageName(null, 3), '3')
  assert.equal(pageNameAndPlace(book, 3), 'i (3)')
  assert.equal(pageNameAndPlace(book, 2), '2')
  assert.equal(pageNameAndPlace(undefined, 7), '7')
})

test('the place in the file shows only beside a name that differs from it', () => {
  assert.equal(pagePlace(null, [4], 210), '/ 210')
  assert.equal(pagePlace(null, [1]), '/ –')
  assert.equal(pagePlace(book, [3], 9), '(3 / 9)')
  assert.equal(pagePlace(book, [2], 9), '/ 9')
  assert.equal(pagePlace(book, [1, 2], 9), '(1–2 / 9)')
})

test('a typed label goes to its page, in any case', () => {
  assert.equal(findPage(book, 'a-1', 1), 8)
  assert.equal(findPage(book, ' cover ', 5), 1)
  assert.equal(findPage(book, 'II', 1), 4)
  // Both are there: the one written like this.
  assert.equal(findPage(book, 'i', 1), 3)
  assert.equal(findPage(book, 'I', 1), 9)
})

test('a label wins over the page count, which any other number means', () => {
  assert.equal(findPage(book, '1', 1), 5)
  assert.equal(findPage(book, '8', 1), 8)
  assert.equal(findPage(book, '99', 1), 99)
  for (const nothing of ['', '  ', '0', 'iv', '-2', '1.5'])
    assert.equal(findPage(book, nothing, 1), undefined)
})

test('a repeated label goes to the next page with it, then around', () => {
  const chapters = ['1', '2', '1', '2', '1']
  assert.equal(findPage(chapters, '1', 1), 3)
  assert.equal(findPage(chapters, '1', 3), 5)
  assert.equal(findPage(chapters, '1', 5), 1)
})

test('the widest pages set the room in the bar', () => {
  assert.deepEqual(plain(widestPages(book, false)), [1])
  assert.deepEqual(plain(widestPages(['i', 'ii', 'iii', '1', '10'], true)), [3, 4])
  assert.deepEqual(plain(widestPages(['i', 'ii', 'Appendix'], true)), [3])
  assert.deepEqual(plain(widestPages(['llll', 'MMMM'], false)), [2])
})

test('a PDF bookmark carries the name of its page, and takes over a new one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-page-labels-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'a.pdf')
  writeFileSync(file, '')
  const store = join(dir, 'bookmarks.json')
  const position = { zoom: 1, scrollTop: 0, scrollLeft: 0 }
  const bookmarks = new Bookmarks(store)
  bookmarks.add(file, { ...position, page: 2 }, '', 'ii')
  bookmarks.add(file, { ...position, page: 4 }, '')
  bookmarks.add(file, position, 'Text')
  const names = () => plain(new Bookmarks(store).list().map((b) => b.pageLabel ?? null))
  assert.deepEqual(names(), [null, null, 'ii'])
  assert.equal(bookmarks.setPageLabels(file, ['i', 'ii', '', '1']), true)
  assert.deepEqual(names(), [null, '1', 'ii'])
  assert.equal(bookmarks.setPageLabels(file, ['i', 'ii', '', '1']), false)
  assert.equal(bookmarks.setPageLabels(file, []), true)
  assert.deepEqual(names(), [null, null, null])
})
