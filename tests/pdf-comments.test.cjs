const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { readComments, orderComments, scanComments } = loadTs(
  resolve('src/renderer/src/pdf/comments.ts'),
  {},
  { performance, requestIdleCallback: (run) => setImmediate(run) }
)
const { commentDate } = loadTs(resolve('src/renderer/src/pdf/comment-date.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

const mark = (id, text, more = {}) => ({
  id,
  subtype: 'Highlight',
  annotationFlags: 4,
  rect: [10, 700, 200, 714],
  color: null,
  hasAppearance: false,
  titleObj: { str: 'Kim' },
  contentsObj: { str: text },
  modificationDate: 'D:20261103',
  ...more
})
const reply = (id, to, text, more) =>
  mark(id, text, { subtype: 'Text', annotationFlags: 30, inReplyTo: to, replyType: 'R', ...more })
const read = (...annotations) => plain(readComments(annotations, 3))

test('only marks that someone wrote on are comments', () => {
  const found = read(
    mark('a', ' one\r\ntwo\r'),
    mark('b', '  '),
    mark('c', 'a link', { subtype: 'Link' }),
    mark('d', 'the window of a', { subtype: 'Popup' }),
    mark('e', 'hidden', { annotationFlags: 2 }),
    mark('f', 'WALL', { titleObj: { str: 'AutoCAD SHX Text' } }),
    mark('g', '', { richText: { str: 'only rich' } })
  )
  assert.deepEqual(
    found.map(({ id, text, page }) => [id, text, page]),
    [
      ['a', 'one\ntwo', 3],
      ['g', 'only rich', 3]
    ]
  )
})

test('replies go under what they are about, oldest first, without review states', () => {
  const [comment, ...others] = read(
    reply('r2', 'r1', 'second', { creationDate: 'D:20261105' }),
    mark('a', ''),
    reply('r1', 'a', 'first', { creationDate: 'D:20261104' }),
    reply('s', 'a', 'Accepted set by Kim', { state: 'Accepted' })
  )
  assert.equal(others.length, 0)
  assert.equal(comment.id, 'a')
  assert.deepEqual(
    comment.replies.map((r) => r.text),
    ['first', 'second']
  )
})

test('a reply to nothing, or in a circle, is not lost; one to a hidden mark is hidden too', () => {
  const ids = (...annotations) => read(...annotations).map(({ id }) => id)
  assert.deepEqual(ids(reply('r', 'gone', 'text', { annotationFlags: 4 })), ['r'])
  assert.deepEqual(
    ids(
      mark('a', 'x', { inReplyTo: 'b' }),
      mark('b', 'y', { inReplyTo: 'a' }),
      mark('c', 'z', { inReplyTo: 'c' })
    ),
    ['a', 'b', 'c']
  )
  assert.deepEqual(ids(mark('a', 'x', { annotationFlags: 2 }), reply('r', 'a', 'y')), [])
})

test('grouped marks are one comment with both places', () => {
  const quads = [10, 14, 60, 14, 10, 0, 60, 0, 10, 34, 90, 34, 10, 20, 90, 20]
  const [comment, ...others] = read(
    mark('a', 'new word', { subtype: 'Caret', rect: [5, 5, 9, 9] }),
    mark('b', 'new word', { inReplyTo: 'a', replyType: 'Group', quadPoints: quads })
  )
  assert.equal(others.length, 0)
  assert.deepEqual(comment.areas, [
    [5, 5, 9, 9],
    [10, 0, 60, 14],
    [10, 20, 90, 34]
  ])
  assert.deepEqual(comment.replies, [])
})

test('a note gets a picture only when the file has none', () => {
  const icon = (more) => read(mark('a', 'x', more))[0].icon
  assert.equal(icon({ subtype: 'Text', color: [1, 2, 3] }), 'rgb(1 2 3)')
  assert.match(icon({ subtype: 'Text' }), /^rgb/)
  assert.equal(icon({ subtype: 'Text', hasAppearance: true }), null)
  assert.equal(icon({}), null)
})

test('comments follow the columns of the text, or go down the page without text', () => {
  const at = (id, x, y) => mark(id, id, { rect: [x, y, x + 100, y + 12] })
  const comments = readComments([at('right', 320, 700), at('low', 50, 300), at('high', 50, 720)], 1)
  const viewport = { convertToViewportPoint: (x, y) => [x, 800 - y] }
  const line = (x, y) => ({
    str: 'words',
    transform: [10, 0, 0, 10, x, y],
    width: 200,
    height: 10,
    hasEOL: true
  })
  const items = [line(50, 720), line(50, 300), line(320, 720), line(320, 700)]
  const ids = (list) => plain(list.map(({ id }) => id))
  assert.deepEqual(ids(orderComments(comments, items, viewport)), ['high', 'low', 'right'])
  assert.deepEqual(ids(orderComments(comments, [], viewport)), ['high', 'right', 'low'])
})

test('the scan passes over a damaged page and stops when the document closes', async () => {
  const asked = []
  const doc = {
    numPages: 4,
    getPage: async (pageNumber) => {
      asked.push(pageNumber)
      if (pageNumber === 2) throw new Error('damaged')
      return { pageNumber, getAnnotations: async () => [mark(`m${pageNumber}`, 'x')] }
    }
  }
  const told = []
  await scanComments(
    doc,
    (found, done) => told.push([found.length, done]),
    new AbortController().signal
  )
  assert.deepEqual(told, [
    [1, false],
    [3, true]
  ])

  asked.length = 0
  const stop = new AbortController()
  await scanComments(doc, () => stop.abort(), stop.signal)
  assert.ok(asked.length < 4)
})

test('dates are shown in the reader’s language and time', () => {
  const at = (year, month, day, hour, minute) =>
    new Intl.DateTimeFormat('ko', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(year, month, day, hour, minute)
    )
  const utc = new Date(Date.UTC(2026, 10, 3, 1, 15))
  const same = at(2026, 10, 3, utc.getHours(), utc.getMinutes())
  if (utc.getDate() === 3)
    for (const text of ["D:20261103101500+09'00'", 'D:20261103011500Z', "D:20261102214500-03'30"])
      assert.equal(commentDate(text, 'ko'), same)
  // No zone: the writer's clock.
  assert.equal(commentDate('D:20261103101500', 'ko'), at(2026, 10, 3, 10, 15))
  assert.equal(commentDate('D:20261103', 'en'), 'Nov 3, 2026')
  assert.equal(commentDate('D:20261103', 'ko'), '2026. 11. 3.')
  for (const text of [null, '', 'yesterday', 'D:20261399', '2026/11/03'])
    assert.equal(commentDate(text, 'ko'), '')
})
