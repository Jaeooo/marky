const assert = require('node:assert/strict')
const { join } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const load = (path) => loadTs(join(__dirname, '../src/renderer/src', path))
const { allChanges, diffLines, newLineOf, changedPart } = load('changes/diff-lines.ts')
const { readSource } = load('changes/source.ts')
const { rehypeSourceLines } = load('markdown/source-lines.ts')
// Objects made in the module's own context have another prototype.
const plain = (value) => JSON.parse(JSON.stringify(value))
const diff = (before, after) =>
  plain(diffLines(before.split('\n'), after.split('\n'))).map((change) => [
    change.start,
    change.end,
    change.oldStart,
    change.oldEnd
  ])

test('new, changed and removed lines are found', () => {
  assert.deepEqual(diff('a\nb\nc', 'a\nb\nc'), [])
  assert.deepEqual(diff('a\nb\nc', 'a\nx\nb\nc'), [[1, 2, 1, 1]])
  assert.deepEqual(diff('a\nb\nc', 'a\nB\nc'), [[1, 2, 1, 2]])
  assert.deepEqual(diff('a\nb\nc\nd\ne', 'a\nc\nd\nE'), [
    [1, 1, 1, 2],
    [3, 4, 4, 5]
  ])
  assert.deepEqual(diff('', 'a'), [[0, 1, 1, 1]])
})

test('blank lines, spaces at the end and line breaks are no change, and split none', () => {
  assert.deepEqual(diff('a\nb', 'a  \r\n\n\nb'), [])
  assert.deepEqual(diff('# t\n\none\n\ntwo\n\nend', '# t\n\nONE\n\nTWO\n\nend'), [[2, 5, 2, 5]])
  assert.deepEqual(diff('a\n\nb', 'a\n\nnew\n\nb'), [[2, 3, 2, 2]])
})

test('any two texts: applying the changes to the old one gives the new one', () => {
  let seed = 7
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 300; round++) {
    const text = () =>
      Array.from({ length: random(25) + 1 }, () => ['a', 'b', 'c', 'd', ''][random(5)])
    const before = text()
    const after = text()
    const out = []
    let at = 0
    for (const { start, end, oldStart, oldEnd } of allChanges(before, after)) {
      out.push(...before.slice(at, oldStart), ...after.slice(start, end))
      at = oldEnd
    }
    assert.deepEqual([...out, ...before.slice(at)], after)
  }
})

test('large files take little time, also when all of one is new', () => {
  const log = Array.from({ length: 60_000 }, (_, i) => `request ${i}`)
  const start = Date.now()
  const grown = diffLines(log, [...log, 'request new'])
  assert.deepEqual(plain(grown), [{ start: 60_000, end: 60_001, oldStart: 60_000, oldEnd: 60_000 }])
  const other = log.map((line) => `other ${line}`)
  assert.equal(diffLines(log, other).length, 1)
  assert.ok(Date.now() - start < 3000)
})

test('a line of the old text is followed into the new one', () => {
  const changes = allChanges('a\nb\nc\nd'.split('\n'), 'x\n\na\nc\nd'.split('\n'))
  assert.equal(newLineOf(changes, 0), 2)
  assert.equal(newLineOf(changes, 1), 3) // removed: what stands there now
  assert.equal(newLineOf(changes, 3), 4)
})

test('the new words of a line, unless most of it is new', () => {
  const part = (before, after) => {
    const found = changedPart(before, after)
    return found && after.slice(found.start, found.end)
  }
  assert.equal(part('물결의 간격은 3.2 m입니다', '물결의 간격은 3.8 m입니다'), '3.8')
  assert.equal(part('the reader sees text here', 'the reader finds text here'), 'finds')
  assert.equal(part('one two three', 'one three'), null)
  assert.equal(part('abc', 'xyz'), null)
})

test('a code file is compared without its fence', () => {
  assert.deepEqual(plain(readSource('```ts\na\nb\n```\n')), { lines: ['a', 'b'], file: true })
  assert.deepEqual(plain(readSource('```ts\na\n```\n\ntext\n\n```\nb\n```\n')).file, false)
  assert.equal(readSource('# t\n').file, false)
})

test('blocks carry their source lines, also around raw HTML', async () => {
  const [{ default: Markdown }, { default: raw }, React, server] = await Promise.all([
    import('react-markdown'),
    import('rehype-raw'),
    import('react'),
    import('react-dom/server')
  ])
  const children = '# t\n\none\ntwo\n\n- a\n- b\n\n<p align="center">x</p>\n\n```\nc\n```\n'
  const html = server.renderToStaticMarkup(
    React.createElement(Markdown, { children, rehypePlugins: [raw, rehypeSourceLines] })
  )
  for (const [tag, lines] of [
    ['h1', '1-1'],
    ['p', '3-4'],
    ['ul', '6-7'],
    ['li', '7-7'],
    ['pre', '11-13']
  ])
    assert.match(html, new RegExp(`<${tag} data-source-lines="${lines}"`))
  assert.match(html, /<p align="center" data-source-lines="9-9"/)
})
