const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const load = (name) => loadTs(join(__dirname, `../src/renderer/src/table/${name}.ts`))
const { sortedOrder, parseAmount, parseDate } = load('sort-values')
const { readTable, columnWidths } = load('table-model')
const { tableToClipboard } = load('table-copy')
const sorted = (cells, descending = false) =>
  Array.from(sortedOrder(cells, descending), (i) => cells[i])

test('numbers sort by value, with signs, commas, currencies, percent and units', () => {
  assert.deepEqual(sorted(['1,200원', '900원', '₩10,500', '-3원']), [
    '-3원',
    '900원',
    '1,200원',
    '₩10,500'
  ])
  assert.deepEqual(sorted(['12.5%', '9%', '+100%']), ['9%', '12.5%', '+100%'])
  assert.deepEqual(sorted(['1.5 GB', '900 MB', '20 KB']), ['20 KB', '900 MB', '1.5 GB'])
  assert.deepEqual(sorted(['1 km', '30 cm', '2 m']), ['30 cm', '2 m', '1 km'])
  assert.deepEqual(sorted(['3억', '1억 2,000만', '9,000만']), ['9,000만', '1억 2,000만', '3억'])
  assert.equal(parseAmount('1.2.3'), null)
  assert.equal(parseAmount('10-20'), null)
  assert.equal(parseAmount('14:30'), null)
})

test('dates sort by day and time in the usual ways to write them', () => {
  assert.deepEqual(sorted(['2026. 12. 1.', '2026. 2. 10.', '2025. 12. 31.']), [
    '2025. 12. 31.',
    '2026. 2. 10.',
    '2026. 12. 1.'
  ])
  assert.deepEqual(sorted(['10월 2일', '5월 3일', '5월 12일 (화)']), [
    '5월 3일',
    '5월 12일 (화)',
    '10월 2일'
  ])
  assert.deepEqual(sorted(['Mar 3, 2026', '12 January 2026', 'Dec 1, 2025']), [
    'Dec 1, 2025',
    '12 January 2026',
    'Mar 3, 2026'
  ])
  assert.deepEqual(sorted(['2026-05-01 14:00', '2026-05-01 09:30']), [
    '2026-05-01 09:30',
    '2026-05-01 14:00'
  ])
  assert.ok(parseDate('2/1/2026') < parseDate('12/1/2025') === false)
  assert.equal(parseDate('2026.5'), null)
  assert.equal(parseDate('2026-13-01'), null)
})

test('text sorts in Korean order, with numbers inside by value', () => {
  assert.deepEqual(sorted(['하늘', '가지', 'apple', '나무']), ['가지', '나무', '하늘', 'apple'])
  assert.deepEqual(sorted(['제10장', '제2장', 'v1.10.0', 'v1.9.2']).slice(0, 2), [
    '제2장',
    '제10장'
  ])
  assert.deepEqual(sorted(['v1.10.0', 'v1.9.2']), ['v1.9.2', 'v1.10.0'])
})

test('empty cells stay last both ways, odd ones before them, equal rows keep their order', () => {
  const cells = ['3', '-', '1', '', '2', '5', '4', '미정']
  assert.deepEqual(sorted(cells), ['1', '2', '3', '4', '5', '미정', '-', ''])
  assert.deepEqual(sorted(cells, true), ['5', '4', '3', '2', '1', '미정', '-', ''])
  assert.deepEqual(Array.from(sortedOrder(['b', 'a', 'b', 'a'], true)), [0, 2, 1, 3])
})

const cell = (tagName, value, properties = {}) => ({
  type: 'element',
  tagName,
  properties,
  children: [{ type: 'text', value }]
})
const node = (tagName, ...children) => ({ type: 'element', tagName, properties: {}, children })
const table = (head, ...rows) =>
  node(
    'table',
    node('thead', node('tr', ...head)),
    { type: 'text', value: '\n' },
    node('tbody', ...rows.map((row) => node('tr', ...row)))
  )

test('only a table with one header row and no merged cells is read', () => {
  const head = [cell('th', 'a'), cell('th', 'b')]
  const row = [cell('td', '1'), cell('td', '2')]
  assert.deepEqual(JSON.parse(JSON.stringify(readTable(table(head, row)))), {
    header: ['a', 'b'],
    rows: [['1', '2']]
  })
  assert.equal(readTable(table(head, [cell('td', '1', { colSpan: 2 })])), null)
  assert.equal(readTable(table(head, [cell('td', '1', { rowSpan: '2' }), row[1]])), null)
  assert.equal(readTable(table(head, [row[0]])), null)
  assert.equal(readTable(node('table', node('tbody', node('tr', ...row)))), null)
})

test('a column asks for the width of its longest text, up to a limit', () => {
  const [short, long] = columnWidths({
    header: ['가', '설명'],
    rows: [['10', '긴 설명 '.repeat(20)]]
  })
  assert.ok(short < 3)
  assert.equal(long, 9)
})

test('a copied table keeps its cells apart in HTML and in plain text', () => {
  const td = (text, more) => ({ text, header: false, align: '', colSpan: 1, rowSpan: 1, ...more })
  const { html, text } = tableToClipboard([
    [td('a & b', { header: true }), td('n', { header: true, align: 'right' }), td('c')],
    [td('one\ntwo', { rowSpan: 2 }), td('<x>', { colSpan: 2 })],
    [td('1'), td('2')]
  ])
  assert.equal(text, 'a & b\tn\tc\r\none two\t<x>\t\r\n\t1\t2')
  assert.match(html, /<th>a &amp; b<\/th><th style="text-align:right">n<\/th>/)
  assert.match(html, /<td rowspan="2">one<br [^>]*>two<\/td><td colspan="2">&lt;x&gt;<\/td>/)
})
