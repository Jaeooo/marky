const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { inReadingOrder } = loadTs(resolve('src/shared/reading-order.ts'))
const item = (str, x, y, width, hasEOL = false) => ({
  str,
  transform: [10, 0, 0, 10, x, y],
  width,
  height: 10,
  hasEOL
})
const read = (items) =>
  inReadingOrder(items)
    .map((part) => (part.str ?? '') + (part.hasEOL ? '/' : ''))
    .join('')

test('formulas drawn after the text go back to their places in it', () => {
  assert.equal(
    read([
      item('cost is', 0, 100, 40, true),
      item(', then ', 30, 85, 30),
      item(' ', 60, 85, 22),
      item('dollars', 82, 85, 40, true),
      item('footer', 0, 10, 40, true),
      // At the end of a line, at the start of one, and in the middle in two pieces.
      item('1+2', 43, 100, 20, true),
      item('=3', 0, 85, 28, true),
      item('4', 63, 85, 8),
      item('5', 71, 88, 8, true)
    ]),
    'cost is1+2/=3, then  45dollars/footer/'
  )
})

test('columns, and text already in order, stay as they are', () => {
  const columns = [
    item('left one', 0, 100, 100, true),
    item('left two', 0, 85, 100, true),
    item('right one', 130, 100, 100, true),
    item('right two', 130, 85, 100)
  ]
  assert.equal(read(columns), 'left one/left two/right one/right two')
  const marked = [{ type: 'beginMarkedContent', tag: 'P' }, ...columns]
  assert.equal(inReadingOrder(marked).length, 5)
  assert.equal(inReadingOrder([]).length, 0)
})

test('a footer drawn before its page goes last', () => {
  assert.equal(
    read([
      item('7', 0, 10, 10),
      item('Guide', 200, 12, 40, true),
      item('Title', 0, 200, 40, true),
      item('text', 0, 100, 40)
    ]),
    'Title/text/7Guide/'
  )
})

test('the first words of a page whose text runs up the paper are no footer', () => {
  const up = (str, x, y) => ({ ...item(str, x, y, 40), transform: [0, 10, -10, 0, x, y] })
  assert.equal(
    read([up('Table', 20, 50), up('3', 20, 95), up('next', 40, 50), up('line', 40, 95)]),
    'Table3nextline'
  )
  assert.equal(
    read([item('7', 0, 10, 10, true), up('Table', 20, 50), up('3', 20, 95)]),
    'Table3/7/'
  )
})
