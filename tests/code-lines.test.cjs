const assert = require('node:assert/strict')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const loadTs = require('./helpers/load-ts.cjs')
const { CHUNK_LINES, lineNumbers, parseLineTarget, splitLines, unfence } = loadTs(
  join(__dirname, '../src/renderer/src/code/lines.ts')
)
const { asMarkdown, isCodeFile } = loadTs(resolve('src/main/document-links.ts'))
const { codeTokenElements } = loadTs(
  join(__dirname, '../src/renderer/src/components/HighlightedCode.tsx')
)
// Objects made in the module's own context have another prototype.
const plain = (value) => JSON.parse(JSON.stringify(value))

test('a code file comes back out of its fence unchanged', () => {
  for (const content of [
    'let a = 1\n',
    '',
    'a\r\n\r\nb\n',
    'cat <<E\n```js\nx\n`````\nE\n',
    '\n\nlast\n'
  ])
    assert.deepEqual(plain(unfence(asMarkdown('a.ts', content))), {
      text: content.replace(/\n$/, '') + '\n',
      language: 'ts'
    })
})

test('source, data and logs are code files; prose and notebooks are not', () => {
  for (const path of ['a.ts', 'A.PY', 'b.json', 'c.log', 'd.yaml']) assert.ok(isCodeFile(path))
  for (const path of ['a.md', 'a.txt', 'a.srt', 'a.ipynb', 'a.pdf', 'README', 'a.constructor'])
    assert.ok(!isCodeFile(path), path)
})

test('blocks of lines cover the text without gaps and count its lines', () => {
  const lines = Array.from({ length: CHUNK_LINES * 2 + 3 }, (_, i) => 'x'.repeat(i % 7))
  const text = lines.join('\n') + '\n'
  const chunks = splitLines(text)
  assert.deepEqual(plain(chunks.map(({ line, lines }) => [line, lines])), [
    [1, CHUNK_LINES],
    [CHUNK_LINES + 1, CHUNK_LINES],
    [CHUNK_LINES * 2 + 1, 3]
  ])
  assert.equal(chunks.map(({ start, end }) => text.slice(start, end)).join(''), text)
  assert.equal(splitLines('\n').length, 1)
  assert.equal(splitLines('\n')[0].lines, 1)
  assert.equal(splitLines('a\n\nb')[0].lines, 3)
})

test('numbers stand at the first row of a wrapped line', () => {
  const chunk = { line: 9, lines: 3 }
  assert.equal(lineNumbers(chunk), '9\n10\n11\n')
  assert.equal(lineNumbers(chunk, [1, 3, 1]), '9\n10\n\n\n11\n')
})

test('a line, a column and a pasted place are understood', () => {
  assert.deepEqual(plain(parseLineTarget('120')), { line: 120 })
  assert.deepEqual(plain(parseLineTarget(' 120:8 ')), { line: 120, column: 8 })
  assert.deepEqual(plain(parseLineTarget('120:')), { line: 120 })
  assert.deepEqual(plain(parseLineTarget('src/mp3.ts:120:8')), { line: 120, column: 8 })
  assert.deepEqual(plain(parseLineTarget('0')), { line: 1 })
  for (const input of ['', 'abc', '12a', '-']) assert.equal(parseLineTarget(input), null)
})

test('tokens of one block of lines give exactly its text, plain text without an element', () => {
  const style = (light, dark) => ({ '--shiki-light': light, '--shiki-dark': dark })
  const text = 'skip\nconst a\r\n\tb\n'
  const tokens = [
    [
      { content: 'const', offset: 5, htmlStyle: style('#0000FF', '#569CD6') },
      { content: ' a', offset: 10, htmlStyle: style('#000000', '#D4D4D4') }
    ],
    [{ content: 'b', offset: 15, htmlStyle: style('#008000', '#6A9955') }]
  ]
  const html = renderToStaticMarkup(
    React.createElement('i', null, codeTokenElements(text, tokens, 5, text.length))
  )
  assert.equal(html.replace(/<[^>]*>/g, ''), 'const a\r\n\tb\n')
  assert.equal(html.match(/<span/g).length, 2)
  assert.match(html, /color:light-dark\(#0000FF, #569CD6\)/)
})
