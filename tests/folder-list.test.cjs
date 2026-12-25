const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { addMatch, shownFolders, withEntries, shortDates } = loadTs(
  resolve('src/renderer/src/folder/folder-list.ts')
)

const entry = (path, directory = false, modified) => ({
  name: path.split('/').pop(),
  path,
  directory,
  modified
})
const plain = (value) => JSON.parse(JSON.stringify(value))

test('shows the expanded folders that can be reached from the root', () => {
  const listing = new Map([
    ['/r', [entry('/r/a', true), entry('/r/b', true), entry('/r/x.md')]],
    ['/r/a', [entry('/r/a/c', true)]],
    ['/r/b', null]
  ])
  const shown = (...open) => plain(shownFolders('/r', new Set(open), listing))
  assert.deepEqual(shown(), ['/r'])
  // Not read yet (c), unreadable (b) and gone (z).
  assert.deepEqual(shown('/r/a', '/r/a/c', '/r/b', '/r/z'), ['/r', '/r/a', '/r/a/c', '/r/b'])
  // Expanded inside a folded folder.
  assert.deepEqual(shown('/r/a/c'), ['/r'])
})

test('the same entries keep the listing, so that nothing is drawn again', () => {
  const listing = new Map([['/r', [entry('/r/x.md', false, 5)]]])
  assert.equal(withEntries(listing, '/r', [entry('/r/x.md', false, 5)]), listing)
  for (const entries of [null, [], [entry('/r/x.md', false, 6)], [entry('/r/y.md', false, 5)]])
    assert.deepEqual(withEntries(listing, '/r', entries).get('/r'), entries)
  const unreadable = withEntries(listing, '/s', null)
  assert.notEqual(unreadable, listing)
  assert.equal(withEntries(unreadable, '/s', null), unreadable)
})

test('dates are as short as they can be', () => {
  const now = new Date(2026, 11, 24, 15, 0)
  const at = (language, ...date) => shortDates(language, now)(new Date(...date).getTime())
  assert.equal(at('ko', 2026, 11, 24, 9, 5), '09:05')
  assert.equal(at('en', 2026, 11, 24, 0, 5), '00:05')
  assert.equal(at('ko', 2026, 11, 3, 9, 5), '12. 3.')
  assert.equal(at('ko', 2025, 11, 3, 9, 5), '25. 12. 3.')
  assert.equal(at('en', 2026, 11, 3, 9, 5), '12/3')
})

test('a match in a document replaces the one its name gave, or joins the end', () => {
  const named = { path: 'a.pdf', name: 'a.pdf', line: 0, snippet: '' }
  const inText = { ...named, page: 3, snippet: 'text' }
  const other = { ...named, path: 'b.pdf' }
  assert.deepEqual([...addMatch([named, other], inText)], [inText, other])
  assert.deepEqual([...addMatch([other], inText)], [other, inText])
})
