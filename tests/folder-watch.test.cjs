const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve, sep } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const plain = (value) => JSON.parse(JSON.stringify(value))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'muni-watch-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** A FolderWatch on the real disk; `changes` collects what it tells. */
function realWatch(t) {
  const { FolderWatch } = loadTs(resolve('src/main/folder-watch.ts'))
  const changes = []
  const watch = new FolderWatch((change) => changes.push(plain(change)), false)
  t.after(() => watch.close())
  return { watch, changes }
}

const native = (path) => path.replaceAll('/', sep)
const posix = (path) => path.replaceAll(sep, '/')

/**
 * A FolderWatch on a pretended disk: the test sends the events. `gone`: folders that fail.
 * The test writes every path with /, on Windows too.
 */
function fakeWatch(t, oneHandle) {
  const handles = []
  const gone = new Map()
  const { FolderWatch } = loadTs(resolve('src/main/folder-watch.ts'), {
    fs: {
      watch(path, { recursive }, send) {
        const dir = posix(path)
        if (gone.has(dir)) throw Object.assign(new Error(), { code: gone.get(dir) })
        const handle = {
          dir,
          recursive,
          send,
          close: () => handles.splice(handles.indexOf(handle), 1)
        }
        handle.on = (_event, fail) => (handle.fail = fail)
        handles.push(handle)
        return handle
      }
    }
  })
  const changes = []
  const watch = new FolderWatch(
    ({ dirs, watching }) => changes.push({ dirs: plain(dirs).map(posix), watching }),
    oneHandle
  )
  const show = watch.show.bind(watch)
  watch.show = (dirs, sort) => show(dirs.map(native), sort)
  t.after(() => watch.close())
  const open = () => handles.map(({ dir, recursive }) => (recursive ? `${dir} and below` : dir))
  return { watch, changes, handles, gone, open }
}

test('a burst in a folder is told once', async (t) => {
  const dir = folder(t)
  const { watch, changes } = realWatch(t)
  assert.equal(watch.show([dir], 'name'), true)
  for (let i = 0; i < 300; i++) writeFileSync(join(dir, `${i}.md`), 'text')
  await wait(600)
  assert.deepEqual(changes, [{ dirs: [dir], watching: true }])
})

test('only the folders shown count, and none after closing', async (t) => {
  const dir = folder(t)
  for (const name of ['open', 'shut']) mkdirSync(join(dir, name))
  const { watch, changes } = realWatch(t)
  watch.show([dir, join(dir, 'open')], 'name')
  writeFileSync(join(dir, 'shut', 'a.md'), '')
  writeFileSync(join(dir, '.hidden'), '')
  await wait(400)
  assert.deepEqual(changes, [])
  writeFileSync(join(dir, 'open', 'a.md'), '')
  await wait(400)
  assert.deepEqual(changes, [{ dirs: [join(dir, 'open')], watching: true }])
  watch.close()
  writeFileSync(join(dir, 'b.md'), '')
  await wait(400)
  assert.equal(changes.length, 1)
})

test('a folder replaced by another of its name is watched on', async (t) => {
  const dir = folder(t)
  const sub = join(dir, 'sub')
  mkdirSync(sub)
  const { watch, changes } = realWatch(t)
  watch.show([dir, sub], 'name')
  rmSync(sub, { recursive: true })
  mkdirSync(sub)
  await wait(500)
  assert.deepEqual(changes[0].dirs.sort(), [dir, sub])
  changes.length = 0
  writeFileSync(join(sub, 'new.md'), '')
  await wait(500)
  assert.deepEqual(changes, [{ dirs: [sub], watching: true }])
})

test('says so when the root goes away, and recovers when it is back', async (t) => {
  const dir = join(folder(t), 'root')
  mkdirSync(dir)
  const { watch, changes } = realWatch(t)
  watch.show([dir], 'name')
  renameSync(dir, `${dir}-moved`)
  await wait(500)
  // Windows tells nothing here; the app looks again when its window gets the focus.
  if (process.platform === 'win32') watch.recheck()
  assert.deepEqual(changes, [{ dirs: [dir], watching: false }])
  mkdirSync(dir)
  watch.recheck()
  assert.deepEqual(changes[1], { dirs: [dir], watching: true })
})

test('Windows: one handle at the root, recursive only with expanded folders', async (t) => {
  const { watch, changes, handles, open } = fakeWatch(t, true)
  watch.show(['/r'], 'name')
  assert.deepEqual(open(), ['/r'])
  watch.show(['/r', '/r/a', '/r/a/b'], 'name')
  assert.deepEqual(open(), ['/r and below'])
  handles[0].send('rename', 'node_modules/x/index.js')
  await wait(300)
  assert.deepEqual(changes, [])
  handles[0].send('rename', 'a/b/new.md')
  await wait(300)
  assert.deepEqual(changes, [{ dirs: ['/r/a/b'], watching: true }])
  // Another folder is chosen: the handle moves, although both are recursive.
  watch.show(['/s', '/s/a'], 'name')
  assert.deepEqual(open(), ['/s and below'])
  // The system lost events: everything shown is read again.
  handles[0].send('change', null)
  await wait(300)
  assert.deepEqual(changes[1].dirs, ['/s', '/s/a'])
  watch.show([], 'name')
  assert.deepEqual(open(), [])
})

test('Windows: a watch that ends with an error is reported, not opened again at once', async (t) => {
  const { watch, changes, handles, open } = fakeWatch(t, true)
  watch.show(['/r'], 'name')
  handles[0].fail()
  await wait(300)
  assert.deepEqual(changes, [{ dirs: ['/r'], watching: false }])
  assert.deepEqual(open(), [])
  watch.recheck()
  assert.deepEqual(open(), ['/r'])
  assert.equal(changes[1].watching, true)
})

test('a file saved counts only in the date order, which also moves its folder', async (t) => {
  const { watch, changes, handles } = fakeWatch(t, false)
  watch.show(['/r', '/r/a'], 'name')
  handles[1].send('change', 'x.md')
  await wait(300)
  assert.deepEqual(changes, [])
  watch.show(['/r', '/r/a'], 'date')
  handles[1].send('change', 'x.md')
  await wait(300)
  assert.deepEqual(changes, [{ dirs: ['/r/a', '/r'], watching: true }])
})

test('a change that never pauses is still told now and then', async (t) => {
  const { watch, changes, handles } = fakeWatch(t, false)
  watch.show(['/r'], 'name')
  for (let i = 0; i < 48; i++) {
    handles[0].send('rename', `${i}.md`)
    await wait(50)
  }
  assert.equal(changes.length, 1)
})

test('a folder that cannot be watched is reported, one that is just gone is not', (t) => {
  const { watch, gone } = fakeWatch(t, false)
  gone.set('/r/a', 'ENOENT')
  assert.equal(watch.show(['/r', '/r/a'], 'name'), true)
  gone.set('/r/b', 'ENOSPC')
  assert.equal(watch.show(['/r', '/r/b'], 'name'), false)
  assert.equal(watch.show(['/r'], 'name'), true)
  gone.set('/s', 'ENOENT')
  assert.equal(watch.show(['/s'], 'name'), false)
})
