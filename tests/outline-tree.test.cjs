const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { buildOutline, foldableKeys, matchingRows, unfoldedRows, visibleEntry } = loadTs(
  resolve('src/renderer/src/headings/outline-tree.ts')
)
const plain = (value) => JSON.parse(JSON.stringify(value))
const outline = (...items) =>
  buildOutline(items.map(([level, text], i) => ({ id: `h${i}`, level, text })))
const titles = (entries, rows) =>
  Array.from(
    rows,
    ({ index, context }) => entries[index].key.split('\n').pop() + (context ? '*' : '')
  )

const book = outline(
  [1, '1장 설정'],
  [2, '개요'],
  [3, '처음 할 때'],
  [2, 'Display Settings'],
  [1, '2장 검색'],
  [2, '개요'],
  [2, '개요']
)

test('entries know their depth and parent, also when a level is skipped', () => {
  assert.deepEqual(plain(book.map((e) => [e.depth, e.parent, e.hasChildren])), [
    [0, -1, true],
    [1, 0, true],
    [2, 1, false],
    [1, 0, false],
    [0, -1, true],
    [1, 4, false],
    [1, 4, false]
  ])
  const skipped = outline([3, 'deep first'], [2, 'top'], [4, 'child'])
  assert.deepEqual(plain(skipped.map((e) => [e.depth, e.parent])), [
    [1, -1],
    [0, -1],
    [2, 1]
  ])
})

test('keys are unique and survive entries added before them', () => {
  assert.equal(new Set(book.map((e) => e.key)).size, book.length)
  const later = outline([1, '새 장'], [1, '1장 설정'], [2, '개요'], [1, '2장 검색'], [2, '개요'])
  assert.equal(later[2].key, book[1].key)
  assert.equal(later[4].key, book[5].key)
})

test('a folded entry hides everything under it, folded or not', () => {
  assert.equal(unfoldedRows(book, new Set()).length, book.length)
  const rows = unfoldedRows(book, new Set([book[0].key, book[1].key]))
  assert.deepEqual(titles(book, rows), ['1장 설정', '2장 검색', '개요', '개요\t1'])
})

test('a hidden entry is represented by the outermost folded one', () => {
  assert.equal(visibleEntry(book, new Set(), 2), 2)
  assert.equal(visibleEntry(book, new Set([book[1].key]), 2), 1)
  assert.equal(visibleEntry(book, new Set([book[0].key, book[1].key]), 2), 0)
  assert.equal(visibleEntry(book, new Set([book[0].key]), 0), 0)
  assert.equal(visibleEntry(book, new Set([book[0].key]), -1), -1)
})

test('fold all leaves a lone title over the document open', () => {
  assert.deepEqual([...foldableKeys(book)], [book[0].key, book[1].key, book[4].key])
  const guide = outline([1, '안내서'], [2, '배경'], [3, '장소'], [2, '방법'])
  assert.deepEqual([...foldableKeys(guide)], [guide[1].key])
  assert.equal(foldableKeys(outline([1, 'a'], [1, 'b'])).size, 0)
})

test('the filter keeps the parents of a match, marked as context', () => {
  assert.deepEqual(titles(book, matchingRows(book, '처음')), ['1장 설정*', '개요*', '처음 할 때'])
  assert.deepEqual(titles(book, matchingRows(book, '1장')), ['1장 설정'])
  assert.deepEqual(matchingRows(book, '없음').length, 0)
})

test('the filter takes words in any order and case, half-typed and decomposed Hangul', () => {
  const find = (query) => titles(book, matchingRows(book, query))
  assert.deepEqual(find(' settings  DISPLAY'), ['1장 설정*', 'Display Settings'])
  assert.deepEqual(find('설저'), ['1장 설정'])
  assert.deepEqual(find('2장 ㄱ'), ['2장 검색'])
  const decomposed = outline([1, '설정'.normalize('NFD')])
  assert.equal(matchingRows(decomposed, '설정').length, 1)
})
