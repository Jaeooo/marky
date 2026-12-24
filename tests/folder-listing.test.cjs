const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } = require('node:fs')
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

test('sorts by name as people count, or by date with the newest first', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-folder-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'old-dir'))
  utimesSync(join(dir, 'old-dir'), 1, 1)
  const files = ['회의 10.md', '회의 2.md', 'b.md', 'A.md', '가계부.md']
  files.forEach((name, i) => {
    writeFileSync(join(dir, name), '')
    utimesSync(join(dir, name), 1000 + i, 1000 + i)
  })
  const names = async (sort) => (await listFolder(dir, sort)).map((e) => e.name)
  const byName = await names('name')
  const korean = byName.filter((name) => /[가-힣]/.test(name))
  assert.equal(byName[0], 'old-dir')
  assert.deepEqual([...korean], ['가계부.md', '회의 2.md', '회의 10.md'])
  // Korean comes before or after English, as the system's language has it.
  assert.deepEqual([...byName.filter((name) => /^[a-z]\./i.test(name))], ['A.md', 'b.md'])
  assert.deepEqual([...(await names('date'))], ['old-dir', ...files.reverse()])
  const [folder, newest] = await listFolder(dir, 'date')
  assert.deepEqual([folder.modified, newest.modified], [1000, 1004000])
  assert.equal((await listFolder(dir))[1].modified, undefined)
})

test('rejects when the folder is gone', async () => {
  await assert.rejects(listFolder(join(tmpdir(), 'muni-no-such-folder')))
})
