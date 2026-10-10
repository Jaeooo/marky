const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const path = join(__dirname, '../src/renderer/src/search/find-matches.ts')
const output = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText
const exported = {}
vm.runInNewContext(output, { exports: exported })
const { findTextMatches, nextMatchIndex } = exported
const matches = (text, query) => JSON.parse(JSON.stringify(findTextMatches(text, query)))

test('literal punctuation cannot become a regular expression', () => {
  const query = 'a+b[0].*'
  const text = `${query} unrelated ${query}`
  assert.deepEqual(matches(text, query), [
    { start: 0, end: query.length },
    { start: text.lastIndexOf(query), end: text.length }
  ])
  assert.deepEqual(matches('axb a.b', '.'), [{ start: 5, end: 6 }])
})

test('case-insensitive matches keep the original text offsets', () => {
  assert.deepEqual(matches('Needle needle NEEDLE', 'needle'), [
    { start: 0, end: 6 },
    { start: 7, end: 13 },
    { start: 14, end: 20 }
  ])
})

test('Korean, emoji and Unicode case folding do not shift range positions', () => {
  assert.deepEqual(matches('😀 문서 문서', '문서'), [
    { start: 3, end: 5 },
    { start: 6, end: 8 }
  ])
  assert.deepEqual(matches('İ 😀 Needle', 'needle'), [{ start: 5, end: 11 }])
  assert.deepEqual(matches('K k', 'k'), [
    { start: 0, end: 1 },
    { start: 2, end: 3 }
  ])
})

test('empty or whitespace-only queries clear results', () => {
  for (const query of ['', ' ', '\t\n']) assert.deepEqual(matches('needle', query), [])
})

test('meaningful spaces stay literal and repeated matches do not overlap', () => {
  assert.deepEqual(matches('needle needle', ' needle'), [{ start: 6, end: 13 }])
  assert.deepEqual(matches('banana', 'ana'), [{ start: 1, end: 4 }])
  assert.deepEqual(matches('abc', 'missing'), [])
})

test('backslashes and brackets are searched as ordinary text', () => {
  assert.deepEqual(matches('C:\\[notes] C:\\notes', 'C:\\[notes]'), [{ start: 0, end: 10 }])
})

test('navigation wraps at both ends and safely handles zero or one result', () => {
  assert.equal(nextMatchIndex(2, 3, 1), 0)
  assert.equal(nextMatchIndex(0, 3, -1), 2)
  assert.equal(nextMatchIndex(1, 3, 1), 2)
  assert.equal(nextMatchIndex(1, 3, -1), 0)
  assert.equal(nextMatchIndex(0, 0, 1), 0)
  assert.equal(nextMatchIndex(0, 0, -1), 0)
  assert.equal(nextMatchIndex(0, 1, 1), 0)
  assert.equal(nextMatchIndex(0, 1, -1), 0)
})
