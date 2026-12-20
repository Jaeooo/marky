const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { Bookmarks } = loadTs(resolve('src/main/bookmarks.ts'), {
  crypto: require('node:crypto')
})
const plain = (value) => JSON.parse(JSON.stringify(value))
const position = { zoom: 1, scrollTop: 120, scrollLeft: 0 }

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'muni-bookmarks-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'a.md')
  writeFileSync(file, '# A')
  return { dir, file, store: join(dir, 'bookmarks.json') }
}

test('adds newest first, survives a restart, and removes by id', (t) => {
  const { file, store } = setup(t)
  const bookmarks = new Bookmarks(store)
  bookmarks.add(file, position, 'Intro')
  bookmarks.add(file, { ...position, scrollTop: 900 }, 'Later')
  assert.deepEqual(plain(bookmarks.list().map((b) => b.label)), ['Later', 'Intro'])
  const reloaded = new Bookmarks(store)
  const [later, intro] = reloaded.list()
  assert.equal(later.position.scrollTop, 900)
  reloaded.remove(later.id)
  assert.deepEqual(plain(new Bookmarks(store).list().map((b) => b.id)), [intro.id])
})

test('bookmarks of files that no longer exist drop out; damaged entries are ignored', (t) => {
  const { dir, file, store } = setup(t)
  writeFileSync(
    store,
    JSON.stringify([
      { id: 'ok', path: file, label: 'x', position, createdAt: 1 },
      { id: 'gone', path: join(dir, 'missing.md'), label: '', position, createdAt: 2 },
      { id: 'bad', path: file, position: { zoom: 7 }, createdAt: 3 },
      null
    ])
  )
  assert.deepEqual(plain(new Bookmarks(store).list().map((b) => b.id)), ['ok'])
})

test('finds the bookmark at a spot: same PDF page, or text within two lines at any zoom', (t) => {
  const { file, store } = setup(t)
  const bookmarks = new Bookmarks(store)
  bookmarks.add(file, position, 'Intro')
  assert.equal(bookmarks.at(file, { ...position, scrollTop: 150 })?.label, 'Intro')
  assert.equal(bookmarks.at(file, { zoom: 2, scrollTop: 260, scrollLeft: 0 })?.label, 'Intro')
  assert.equal(bookmarks.at(file, { ...position, scrollTop: 400 }), undefined)
  assert.equal(bookmarks.at(file + 'x', position), undefined)
  bookmarks.add(file, { zoom: 1, scrollTop: 0, scrollLeft: 0, page: 3 }, 'P3')
  assert.equal(bookmarks.at(file, { zoom: 2, scrollTop: 5000, scrollLeft: 0, page: 3 })?.label, 'P3')
  assert.equal(bookmarks.at(file, { zoom: 1, scrollTop: 0, scrollLeft: 0, page: 4 }), undefined)
})

test('a bookmark whose file is away comes back when the file returns', (t) => {
  const { dir, store } = setup(t)
  const away = join(dir, 'usb.md')
  writeFileSync(away, '# U')
  new Bookmarks(store).add(away, position, 'U')
  rmSync(away)
  assert.equal(new Bookmarks(store).list().length, 0)
  writeFileSync(away, '# U')
  assert.deepEqual(plain(new Bookmarks(store).list().map((b) => b.label)), ['U'])
})
