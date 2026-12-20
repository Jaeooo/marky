const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { listFolder } = loadTs(resolve('src/main/folder-listing.ts'), {
  'fs/promises': require('node:fs/promises')
})

test('lists folders first, then only files Muni opens, skipping hidden and node_modules', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-folder-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of ['b-dir', 'a-dir', '.git', 'node_modules']) mkdirSync(join(dir, name))
  for (const name of ['10.md', '2.md', 'paper.pdf', 'archive.zip', '.hidden.md'])
    writeFileSync(join(dir, name), '')
  const names = (await listFolder(dir)).map((e) => e.name)
  assert.deepEqual(JSON.parse(JSON.stringify(names)), [
    'a-dir',
    'b-dir',
    '2.md',
    '10.md',
    'paper.pdf'
  ])
})

test('rejects when the folder is gone', async () => {
  await assert.rejects(listFolder(join(tmpdir(), 'muni-no-such-folder')))
})
