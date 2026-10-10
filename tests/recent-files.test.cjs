const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { RecentFiles } = loadTs(resolve('src/main/recent-files.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

function history(t, initial) {
  const dir = mkdtempSync(join(tmpdir(), 'marky-recent-test-'))
  const path = join(dir, 'recent.json')
  const files = Array.from({ length: 35 }, (_, i) => join(dir, `file-${i}.md`))
  for (const file of files) writeFileSync(file, '# Test')
  if (initial) writeFileSync(path, initial(files))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { path, files, store: new RecentFiles(path) }
}

test('existing recent.json files load without losing paths or changing opening dates', (t) => {
  const { store, files } = history(t, (files) =>
    JSON.stringify([
      { path: files[1], name: 'file-1.md', openedAt: 200 },
      { path: files[0], name: 'file-0.md', openedAt: 100 }
    ])
  )
  assert.deepEqual(plain(store.list()), [
    { path: files[1], name: 'file-1.md', openedAt: 200, pinned: false },
    { path: files[0], name: 'file-0.md', openedAt: 100, pinned: false }
  ])
})

test('pin and unpin preserve opening dates, sort correctly and survive a restart', (t) => {
  const { store, files, path } = history(t, (files) =>
    JSON.stringify([
      { path: files[1], name: 'file-1.md', openedAt: 200 },
      { path: files[0], name: 'file-0.md', openedAt: 100 }
    ])
  )
  store.setPinned(files[0], true)
  assert.equal(store.list()[0].path, files[0])
  assert.equal(store.list()[0].openedAt, 100)
  const reopened = new RecentFiles(path)
  assert.equal(reopened.list()[0].pinned, true)
  reopened.add(files[2])
  assert.equal(reopened.list()[0].path, files[0])
  reopened.setPinned(files[0], false)
  assert.deepEqual(plain(reopened.list().map((entry) => entry.path)), [
    files[2],
    files[1],
    files[0]
  ])
  assert.equal(new RecentFiles(path).list().at(-1).pinned, false)
})

test('reopening a pinned file retains its pin and updates one shared history record', (t) => {
  const { store, files, path } = history(t)
  store.add(files[0])
  store.setPinned(files[0], true)
  store.add(files[1])
  store.add(files[0])
  assert.equal(store.list().length, 2)
  assert.equal(store.list()[0].path, files[0])
  assert.equal(store.list()[0].pinned, true)
  const copy = store.list()
  copy[0].pinned = false
  assert.equal(store.list()[0].pinned, true)
  assert.equal(new RecentFiles(path).list()[0].pinned, true)
})

test('Clear all preserves pins on disk; explicit removal still removes a pinned entry', (t) => {
  const { store, files, path } = history(t)
  store.add(files[0])
  store.setPinned(files[0], true)
  store.add(files[1])
  store.clear()
  assert.equal(store.list().length, 1)
  assert.equal(store.list()[0].path, files[0])
  assert.equal(new RecentFiles(path).list()[0].pinned, true)
  store.clear()
  assert.equal(store.list().length, 1)
  store.remove(files[0])
  assert.equal(new RecentFiles(path).list().length, 0)
})

test('new recent entries never evict pins and ordinary history remains bounded to 15', (t) => {
  const { store, files } = history(t)
  store.add(files[0])
  store.setPinned(files[0], true)
  store.add(files[1])
  store.setPinned(files[1], true)
  for (const file of files.slice(2)) store.add(file)
  const entries = store.list()
  assert.equal(entries.length, 17)
  assert.deepEqual(
    new Set(entries.filter((entry) => entry.pinned).map((entry) => entry.path)),
    new Set([files[0], files[1]])
  )
  assert.equal(entries[2].path, files.at(-1))
  store.setPinned(files[0], false)
  assert.equal(store.list().length, 16)
  assert.equal(store.list().filter((entry) => !entry.pinned).length, 15)
})

test('missing files are pruned without dropping surviving pins', (t) => {
  const { store, files, path } = history(t)
  store.add(files[0])
  store.setPinned(files[0], true)
  store.add(files[1])
  rmSync(files[1])
  assert.equal(store.list().length, 1)
  assert.equal(JSON.parse(readFileSync(path, 'utf8'))[0].path, files[0])
  rmSync(files[0])
  assert.equal(store.list().length, 0)
  assert.equal(new RecentFiles(path).list().length, 0)
})

test('damaged history, invalid records and duplicates do not prevent startup', (t) => {
  assert.equal(history(t, () => '{bad json').store.list().length, 0)
  const { store, files } = history(t, (files) =>
    JSON.stringify([
      null,
      { path: 1, openedAt: 100 },
      { path: files[1], openedAt: -1 },
      { path: files[2], openedAt: '100' },
      { path: files[0], openedAt: 100, pinned: true },
      { path: files[0], openedAt: 100, pinned: false }
    ])
  )
  assert.deepEqual(plain(store.list()), [
    { path: files[0], name: 'file-0.md', openedAt: 100, pinned: true }
  ])
  store.setPinned('/unknown.md', true)
  assert.equal(store.list().length, 1)
})

test('recent context menus offer the action matching the current pin state', () => {
  let items
  let value
  const { showRecentMenu } = loadTs(
    resolve('src/main/context-menu.ts'),
    {
      electron: {
        Menu: {
          buildFromTemplate: (template) => {
            items = template
            return { popup() {} }
          }
        },
        clipboard: {},
        shell: {}
      }
    },
    { process }
  )
  const options = {
    window: {},
    path: '/a.md',
    t: (key) => key,
    open() {},
    remove() {},
    setPinned: (pinned) => {
      value = pinned
    }
  }
  showRecentMenu({ ...options, pinned: false })
  const pin = items.find((item) => item.label === 'context.pinRecent')
  pin.click()
  assert.equal(value, true)
  showRecentMenu({ ...options, pinned: true })
  const unpin = items.find((item) => item.label === 'context.unpinRecent')
  unpin.click()
  assert.equal(value, false)
})
