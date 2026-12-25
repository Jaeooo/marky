// What the reader saves, in the running app and after the next start.
const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-stores-'))
const files = require('./fixtures.cjs').write(root)
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

const has = (part) => `document.body.innerText.includes(${JSON.stringify(part)})`
const json = JSON.stringify
const profile = (name) => {
  const folder = join(root, name)
  mkdirSync(folder)
  return folder
}
const saved = (folder, name) => JSON.parse(readFileSync(join(folder, name), 'utf8'))

test('bookmarks, highlights, places and tabs are there at the next start', async () => {
  const data = profile('kept')
  let app = await start({ files: [files.markdown, files.second], data })
  try {
    const doc = await app.doc(has('여기까지'))
    await doc.run(
      `[...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 900).scrollTo(0, 700)`
    )
    await sleep(500) // The page tells its place once the scrolling rests.
    assert.equal(await doc.run(`marky.toggleBookmark('끝')`), 'added')
    assert.equal(await doc.run(`marky.bookmarkHere()`), true)
    await doc.run(
      `marky.addHighlight({ text: '여기까지', prefix: '', suffix: '', start: 3, color: 'blue' })`
    )
    // Neither is a highlight: no text, and a page in a file that has none.
    await doc.run(`marky.addHighlight({ text: ' ', prefix: '', suffix: '' })`)
    await doc.run(`marky.addHighlight({ text: 'a', prefix: '', suffix: '', page: 2 })`)
    const [mark] = await doc.run(`marky.listHighlights(${json(files.second)})`)
    assert.deepEqual(
      { ...mark, id: typeof mark.id, createdAt: typeof mark.createdAt },
      {
        text: '여기까지',
        prefix: '',
        suffix: '',
        start: 3,
        color: 'blue',
        id: 'string',
        createdAt: 'number'
      }
    )
    await doc.run(`marky.setRecentPinned(${json(files.second)}, true)`)
    // The other tab has not been shown yet, so its file is not a recent one.
    const recent = await doc.run(`marky.listRecent()`)
    assert.deepEqual(
      recent
        .filter((entry) => entry.path.startsWith(root))
        .map((entry) => [entry.name, entry.pinned]),
      [['둘째.md', true]]
    )
    await sleep(900) // Places are written half a second later.
  } finally {
    await app.stop({ keep: true })
  }
  assert.deepEqual(saved(data, 'open-tabs.json'), {
    paths: [files.markdown, files.second],
    active: 1
  })
  assert.deepEqual(Object.keys(saved(data, 'recent.json')[0]), [
    'path',
    'name',
    'openedAt',
    'pinned'
  ])

  app = await start({ data })
  try {
    const doc = await app.doc(has('여기까지'))
    await doc.until(`[...document.querySelectorAll('*')].some((e) => e.scrollTop > 500)`)
    await (await app.bar()).until(has('첫 문서.md'))
    const [bookmark] = await doc.run(`marky.listBookmarks()`)
    assert.deepEqual([bookmark.path, bookmark.label], [files.second, '끝'])
    assert.equal((await doc.run(`marky.listHighlights(${json(files.second)})`)).length, 1)
    await doc.run(`marky.removeBookmark(${json(bookmark.id)})`)
    assert.deepEqual(await doc.run(`marky.listBookmarks()`), [])
  } finally {
    await app.stop({ keep: true })
  }
})

test('the home screen gets covers, and a file tells about itself', async () => {
  const app = await start({ files: [files.markdown] })
  try {
    const doc = await app.doc(has('첫 제목'))
    const cover = await doc.until(`marky.listCovers().then((all) => all[${json(files.markdown)}])`)
    assert.deepEqual(cover[0], { kind: 'title', text: '첫 제목' })
    const info = await doc.run(`marky.getFileInfo()`)
    assert.deepEqual(
      [info.name, info.folder, info.kind, info.extension, info.password, info.size > 100],
      ['첫 문서.md', files.folder, 'markdown', 'MD', false, true]
    )
    assert.match(await doc.run(`marky.previewDocumentLink('둘째.md')`), /^# 둘째/)
    assert.equal(await doc.run(`marky.previewDocumentLink('https://example.com/x')`), null)
  } finally {
    await app.stop()
  }
})

test('damaged saved files are left aside and the app starts', async () => {
  const data = profile('damaged')
  for (const name of [
    'recent',
    'bookmarks',
    'highlights',
    'reading-positions',
    'open-tabs',
    'settings'
  ])
    writeFileSync(join(data, `${name}.json`), '{"version":')
  const app = await start({ data })
  try {
    const doc = await app.doc()
    const recent = await doc.run(`marky.listRecent()`)
    assert.deepEqual(
      recent.filter((entry) => entry.path.startsWith(root)),
      []
    )
    assert.deepEqual(await doc.run(`marky.listBookmarks()`), [])
  } finally {
    await app.stop()
  }
})
