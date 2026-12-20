const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { searchFolder } = loadTs(resolve('src/main/folder-search.ts'), {
  'fs/promises': require('node:fs/promises')
})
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
  const found = plain(await searchFolder(dir, '  NEEDLE '))
  assert.deepEqual(
    found.map(({ name, line, snippet }) => ({ name, line, snippet })),
    [
      { name: 'a.md', line: 2, snippet: 'some Needle here' },
      { name: join('sub', 'needle-notes.md'), line: 0, snippet: '' }
    ]
  )
})

test('an empty query finds nothing', async () => {
  assert.deepEqual(plain(await searchFolder(tmpdir(), '   ')), [])
})
