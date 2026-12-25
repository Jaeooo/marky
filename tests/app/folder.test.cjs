// The sidebar's folder, files changed by other programs and the folder search in the running app.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join, dirname } = require('node:path')
const { after, test } = require('node:test')
const XLSX = require('xlsx')
const { pdf } = require('./fixtures.cjs')
const { sleep, start } = require('./driver.cjs')

const root = fs.mkdtempSync(join(tmpdir(), 'muni-folder-'))
const json = JSON.stringify
const put = (name, data) => {
  const path = join(root, name)
  fs.mkdirSync(dirname(path), { recursive: true })
  fs.writeFileSync(path, data)
  return path
}
const shows = (text) => `document.body.innerText.includes(${json(text)})`
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return fs.rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

test('a folder is listed in order and tells what changes in it', async () => {
  const dir = join(root, '목록')
  for (const name of [
    '글 10.md',
    '글 2.md',
    '가.md',
    'B.md',
    'a_1.md',
    'a-1.md',
    'a 1.md',
    'É.md',
    '(1).md',
    '漢字.md',
    '9.md',
    '속/x.md'
  ])
    put(join('목록', name), name)
  const app = await start()
  try {
    const doc = await app.doc()
    const names = (sort) =>
      doc.run(`marky.listFolder(${json(dir)}, '${sort}').then((all) => all.map((e) => e.name))`)
    const listed = await names('name')
    assert.equal(listed[0], '속')
    console.log(`order: ${listed.join(' | ')}`)
    assert.ok(listed.indexOf('글 2.md') < listed.indexOf('글 10.md'))
    fs.utimesSync(join(dir, 'B.md'), 9, 9)
    assert.equal((await names('date')).at(-1), 'B.md')
    assert.equal(await doc.run(`marky.listFolder(${json(join(root, 'no'))}, 'name')`), null)

    await doc.run(`window.heard = []; marky.onFolderChanged((change) => heard.push(change))`)
    const inner = join(dir, '속')
    const watch = (dirs) => doc.run(`marky.watchFolders(${json(dirs)}, 'name')`)
    assert.equal(await watch([join(root, 'no')]), false)
    assert.equal(await watch([dir, inner]), true)
    fs.writeFileSync(join(inner, '새 글.md'), 'x')
    const change = await doc.until(`heard.shift()`)
    assert.deepEqual(change, { dirs: [inner], watching: true })
    // It may still be renamed while it is watched.
    fs.renameSync(inner, join(dir, '밖'))
    const renamed = await doc.until(`heard.shift()`)
    assert.ok(renamed.dirs.includes(dir))
    // A burst is told a few times, not once for each file.
    await sleep(500)
    await doc.run('heard.length = 0')
    for (let i = 0; i < 300; i++) fs.writeFileSync(join(dir, `많이 ${i}.md`), 'x')
    await doc.until('heard.length > 0')
    await sleep(700)
    assert.ok((await doc.run('heard.length')) < 10)
  } finally {
    await app.stop()
  }
})

test('an open file shows what another program saves in it', async () => {
  const note = put('글.md', '# 처음 글')
  const app = await start({ files: [note] })
  try {
    const doc = await app.doc(shows('처음 글'))
    fs.writeFileSync(note, '# 고친 글')
    await doc.until(shows('고친 글'))
    // Saved the other way: a new file takes the place of the old one.
    fs.writeFileSync(`${note}.tmp`, '# 바뀐 글')
    fs.renameSync(`${note}.tmp`, note)
    await doc.until(shows('바뀐 글'))
    await doc.run(`window.gone = []; marky.onFileMissing((value) => gone.push(value))`)
    fs.unlinkSync(note)
    await doc.until('gone.at(-1) === true')
    assert.ok(await doc.run(shows('바뀐 글')))
    fs.writeFileSync(note, '# 돌아온 글')
    await doc.until(shows('돌아온 글'))
    assert.equal(await doc.run('gone.at(-1)'), false)

    const paper = put('쪽.pdf', pdf(1))
    await doc.run(`marky.openPath(${json(paper)})`)
    await doc.until(`document.querySelector('[data-pdf-page]') !== null`)
    await doc.run(`window.pdfs = 0; marky.onPdfChanged(() => pdfs++)`)
    fs.writeFileSync(paper, pdf(2).subarray(0, 200))
    await sleep(2000)
    assert.equal(await doc.run('pdfs'), 0, 'half a PDF is not shown')
    fs.writeFileSync(paper, pdf(2))
    await doc.until(`pdfs === 1`)

    const frame = async (text, ms = 10000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(80))
        for (const page of await app.pages())
          for (const code of [
            `document.querySelector('iframe[title]')?.contentDocument.body.innerText.includes(${json(text)})`,
            `!window.marky && ${shows(text)}`
          ])
            if (await page.run(code).catch(() => false)) return
      throw new Error(`no page with ${text}`)
    }
    const page = put('쪽.html', '<meta charset="utf-8"><h1>첫 쪽</h1>')
    await doc.run(`marky.openPath(${json(page)})`)
    await frame('첫 쪽')
    fs.writeFileSync(page, '<meta charset="utf-8"><h1>고친 쪽</h1>')
    await frame('고친 쪽')
    const table = put('표.csv', 'a,b\n1,처음 값\n')
    await doc.run(`marky.openPath(${json(table)})`)
    await frame('처음 값')
    fs.writeFileSync(table, 'a,b\n1,고친 값\n')
    await frame('고친 값')
  } finally {
    await app.stop()
  }
})

test('a search looks into files of every kind', async () => {
  const dir = join(root, '찾기')
  put('찾기/a.md', '처음\n  the Needle in a line\nneedle')
  put('찾기/needle.png', 'x')
  put('찾기/속/b.pdf', pdf(2))
  put('찾기/c.html', '<p>one nee<b>dle</b></p><script>needle()</script>')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['needle in a cell']]), 'a')
  put('찾기/d.xlsx', XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
  put('찾기/e.docx', 'no document at all')
  const app = await start()
  try {
    const doc = await app.doc()
    await doc.run(`window.found = []; marky.onFolderSearchUpdate((update) => found.push(update))`)
    const search = (query) => doc.run(`marky.searchFolder(${json(dir)}, ${json(query)})`)
    const first = await search('NEEDLE')
    assert.equal(first.reading, true)
    const plain = first.matches.map(({ name, line, snippet }) => [name, line, snippet])
    assert.deepEqual(plain, [
      ['a.md', 2, 'the Needle in a line'],
      ['needle.png', 0, '']
    ])
    await doc.until('found.at(-1)?.done', 30000)
    const rest = await doc.run('found.filter((u) => u.match).map((u) => u.match)')
    const by = Object.fromEntries(rest.map((match) => [match.name, match]))
    assert.deepEqual(Object.keys(by).sort(), ['c.html', 'd.xlsx'])
    assert.equal(by['c.html'].snippet, 'one needle')
    await doc.run('found.length = 0')
    await search('Alpha 2')
    await doc.until('found.at(-1)?.done')
    const { name, page, snippet } = (await doc.run('found'))[0].match
    assert.deepEqual([name, page, snippet], ['속\\b.pdf', 2, 'alpha 2'])
    // Read before, so it is quick; a newer search ends the one before.
    await doc.run('found.length = 0')
    void search('alpha')
    await search('needle')
    await doc.until('found.at(-1)?.done')
    assert.equal(await doc.run(`found.every((update) => update.query === 'needle')`), true)
  } finally {
    await app.stop()
  }
})
