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

const count = (text, query, options) =>
  findTextMatches(text, query, { matchCase: false, wholeWord: false, ...options }).length

test('match case tells upper from lower case', () => {
  assert.equal(count('Wave wave WAVE', 'wave'), 3)
  assert.equal(count('Wave wave WAVE', 'wave', { matchCase: true }), 1)
})

test('a whole word has no letter, digit or underscore on either side', () => {
  const words = (text, query) => count(text, query, { wholeWord: true })
  assert.equal(words('wave waves microwave wave_1 wave2 (wave) wave-length Wave.', 'wave'), 4)
  assert.equal(words('getName name', 'name'), 1)
  assert.equal(words('résumé', 'sum'), 0)
  assert.equal(words('a+b a+bc', 'a+b'), 1)
  assert.equal(words('f(x) = 1', '(x)'), 1, 'a query with marks at its ends')
  assert.equal(words('𝒳wave', 'wave'), 0, 'a letter of two UTF-16 units')
  assert.equal(words('この関数は', '関数'), 1, 'no spaces to tell words by')
})

test('a Korean particle may follow a whole word', () => {
  const word = (text, query) => count(text, query, { wholeWord: true }) === 1
  for (const text of [
    '간격',
    '간격은',
    '간격이',
    '간격을',
    '간격의',
    '간격과',
    '간격에서는',
    '간격으로도'
  ])
    assert.ok(word(text, '간격'), text)
  for (const text of ['간격까지의', '간격입니다.', '간격이었다', '"간격"이라고', '간격만을'])
    assert.ok(word(text, '간격'), text)
  for (const text of ['간격표', '줄간격', '간격들은', '간격는', '간격하다', '간격로'])
    assert.ok(!word(text, '간격'), text)
  assert.ok(word('파도가', '파도') && word('파도로', '파도') && word('파도와', '파도'))
  assert.ok(word('물로', '물') && word('물은', '물'))
  assert.ok(
    !word('가을', '가') && !word('사과', '사') && !word('나이', '나'),
    'not a particle here'
  )
  assert.ok(word('PDF는', 'PDF') && word('PDF은', 'PDF') && !word('PDF파일', 'PDF'))
  const split = (text) => text.normalize('NFD')
  assert.ok(word(split('물결의 간격으로도'), split('간격')))
  assert.ok(!word(split('물결의 간격표'), split('간격')))
  assert.ok(!word(split('각'), split('가')), 'half a syllable')
})
