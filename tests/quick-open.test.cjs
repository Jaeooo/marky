const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { findRecentFiles } = loadTs(resolve('src/renderer/src/recent/quick-open.ts'))
const paths = (entries) => Array.from(entries, (entry) => entry.path)
const entries = [
  { path: '/notes/README.md', name: 'README.md', openedAt: 300, pinned: false },
  { path: '/projects/marky/README.md', name: 'README.md', openedAt: 100, pinned: true },
  { path: '/학교/읽기 설정.md', name: '읽기 설정.md', openedAt: 200, pinned: false },
  { path: 'C:\\projects\\guide.pdf', name: 'guide.pdf', openedAt: 250, pinned: true }
]

test('empty queries keep pins first and latest files first without mutating history', () => {
  const before = JSON.stringify(entries)
  assert.deepEqual(paths(findRecentFiles(entries, '  ')), [
    entries[3].path,
    entries[1].path,
    entries[0].path,
    entries[2].path
  ])
  assert.equal(JSON.stringify(entries), before)
})

test('name and folder terms distinguish same-named files, ignoring case and whitespace', () => {
  assert.deepEqual(paths(findRecentFiles(entries, 'readme')), [entries[1].path, entries[0].path])
  assert.deepEqual(paths(findRecentFiles(entries, '  MARKY   ReadMe ')), [entries[1].path])
  assert.deepEqual(paths(findRecentFiles(entries, 'notes readme')), [entries[0].path])
  assert.equal(findRecentFiles(entries, 'marky guide').length, 0)
})

test('Korean filesystem normalization and Windows path separators work together', () => {
  assert.deepEqual(paths(findRecentFiles(entries, '읽기 학교'.normalize('NFD'))), [entries[2].path])
  assert.deepEqual(paths(findRecentFiles(entries, 'projects/guide.PDF')), [entries[3].path])
  assert.deepEqual(paths(findRecentFiles(entries, 'projects\\guide')), [entries[3].path])
})

test('search treats punctuation literally and empty history never yields a selection', () => {
  assert.equal(findRecentFiles(entries, '.*').length, 0)
  assert.equal(findRecentFiles(entries, '설정.md').length, 1)
  assert.equal(findRecentFiles([], '').length, 0)
})
