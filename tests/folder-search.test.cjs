const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { basename, join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { searchDocuments, searchFolder } = loadTs(
  resolve('src/main/folder-search.ts'),
  {
    'fs/promises': require('node:fs/promises')
  },
  { setImmediate }
)
const plain = (value) => JSON.parse(JSON.stringify(value))

test('finds the first matching line and matching file names, skipping hidden and binary files', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-search-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'sub'))
  mkdirSync(join(dir, '.git'))
  mkdirSync(join(dir, 'node_modules'))
  writeFileSync(join(dir, 'a.md'), '# A\r\nsome Needle here\nneedle again')
  writeFileSync(join(dir, 'sub', 'needle-notes.md'), 'nothing')
  writeFileSync(join(dir, 'sub', 'b.md'), 'no match')
  writeFileSync(join(dir, '.git', 'c.md'), 'needle')
  writeFileSync(join(dir, 'node_modules', 'd.md'), 'needle')
  writeFileSync(join(dir, 'e.pdf'), 'needle')
  writeFileSync(join(dir, 'sub', 'needle.pdf'), '')
  writeFileSync(join(dir, 'needle.exe'), 'needle')
  writeFileSync(join(dir, 'needle.png'), '')
  const { matches: found, documents } = plain(await searchFolder(dir, '  NEEDLE '))
  assert.deepEqual(
    found.map(({ name, line, snippet }) => ({ name, line, snippet })),
    [
      { name: 'a.md', line: 2, snippet: 'some Needle here' },
      { name: 'needle.png', line: 0, snippet: '' },
      { name: join('sub', 'needle-notes.md'), line: 0, snippet: '' },
      { name: join('sub', 'needle.pdf'), line: 0, snippet: '' }
    ]
  )
  assert.deepEqual(documents, [join(dir, 'e.pdf'), join(dir, 'sub', 'needle.pdf')])
})

test('an empty query finds nothing', async () => {
  assert.deepEqual(plain(await searchFolder(tmpdir(), '   ')), { matches: [], documents: [] })
})

test('documents give their first match: the page of a PDF, and the text around it', async () => {
  const texts = {
    'a.pdf': ['first page', `${'x'.repeat(40)} the Two words here`],
    'b.docx': ['two words'],
    'c.epub': ['nothing'],
    'd.pdf': null
  }
  const root = resolve('root')
  const found = []
  const search = (isCurrent, read = async (path) => texts[basename(path)]) =>
    searchDocuments(
      root,
      Object.keys(texts).map((name) => join(root, name)),
      'two  WORDS',
      read,
      isCurrent,
      (match) => found.push(plain(match))
    )
  await search(() => true)
  assert.deepEqual(
    found.map(({ name, page, line }) => ({ name, page, line })),
    [
      { name: 'a.pdf', page: 2, line: 0 },
      { name: 'b.docx', page: undefined, line: 0 }
    ]
  )
  assert.match(found[0].snippet, /^…x+ the Two words here$/)
  assert.equal(found[1].snippet, 'two words')
  // Replaced by a newer search while a file is read, or a file that fails.
  found.length = 0
  let current = true
  await search(
    () => current,
    async () => ((current = false), ['two words'])
  )
  await search(
    () => true,
    async () => Promise.reject(new Error('gone'))
  )
  assert.deepEqual(found, [])
})
