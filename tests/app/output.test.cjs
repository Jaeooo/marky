// Printing and export to PDF in the running app. Nothing goes to a printer: a test only notes it.
const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { pdf } = require('./fixtures.cjs')
const { sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-output-'))
const put = (name, data) => {
  writeFileSync(join(root, name), data)
  return join(root, name)
}
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

/** The size and text of each page. */
async function pagesOf(file) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data: new Uint8Array(readFileSync(file)) }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const { items } = await page.getTextContent()
    pages.push({
      size: page.view.slice(2).map((n) => Math.round(n * 100) / 100),
      text: items.map((i) => i.str).join('')
    })
  }
  await doc.destroy()
  return pages
}

test('documents go to paper and into PDF files', async () => {
  const data = mkdtempSync(join(tmpdir(), 'muni-output-data-'))
  writeFileSync(join(data, 'settings.json'), '{"language":"en","theme":"dark"}')
  const words = Array.from({ length: 90 }, (_, i) => `Line ${i}`).join('\n\n')
  const note = put('글.md', `# 물결\n\n$x^2$\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n${words}`)
  const app = await start({ data, files: [note] })
  try {
    const doc = await app.doc(`document.body.innerText.includes('물결')`)
    const choose = async (item, file) => {
      writeFileSync(join(data, 'answer.txt'), file ? `${item}\n${file}` : item)
      await doc.run(`marky.showContextMenu({ type: 'document', selectionText: '' })`)
    }
    const noted = async (what, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100))
        if (app.dialogs().includes(what)) return
      throw new Error(`not noted: ${what}\n${app.dialogs()}\n${app.output()}`)
    }
    const exported = async (name) => {
      const file = join(root, name)
      await choose('Export as PDF…', file)
      for (const end = Date.now() + 20000; Date.now() < end; await sleep(100))
        if (existsSync(file) && readFileSync(file).length) {
          await sleep(300)
          const pages = await pagesOf(file)
          return pages
        }
      throw new Error(`no PDF\n${app.dialogs()}\n${app.output()}`)
    }

    const text = await exported('글.out.pdf')
    assert.ok(app.dialogs().includes(`save: ${join(root, '글.pdf')}`))
    assert.deepEqual(text[0].size, [595.92, 842.88])
    assert.match(text[0].text, /물결/)
    assert.match(text.at(-1).text, /Line 89/)
    const page = put(
      '쪽.html',
      '<meta charset="utf-8"><style>@page{size:10in 5in}</style><h1>쪽</h1>'
    )
    await doc.run(`marky.openPath(${JSON.stringify(page)})`)
    await sleep(1500)
    const sized = await exported('쪽.out.pdf')
    assert.deepEqual(sized[0].size, [720, 360])
    assert.match(sized[0].text, /쪽/)

    // Where it cannot be written, the reader hears why.
    await choose('Export as PDF…', join(root, 'no such folder', 'a.pdf'))
    await noted('error: Could not output the document: ')
    await choose('Print…')
    await noted('print: ')
    const paper = put('쪽들.pdf', pdf(3))
    await doc.run(`marky.openPath(${JSON.stringify(paper)})`)
    await doc.until(`document.querySelector('[data-pdf-page]') !== null`)
    await doc.run(`window.told = []; marky.onOutputProgress((progress) => told.push(progress))`)
    const before = app.dialogs().split('print: ').length
    await choose('Print…')
    await doc.until('told.at(-1) === null', 20000)
    await sleep(500)
    assert.equal(app.dialogs().split('print: ').length, before + 1)
    // A long one says how far it is, and can be stopped.
    const long = put('긴 것.pdf', pdf(400))
    await doc.run(`marky.openPath(${JSON.stringify(long)})`)
    await doc.until(`document.body.innerText.includes('/ 400')`)
    await doc.run('told.length = 0')
    await choose('Print…')
    await doc.until('told.some((progress) => progress?.total === 400)', 20000)
    await doc.run('marky.cancelOutput()')
    await doc.until('told.at(-1) === null')
    await sleep(1000)
    assert.equal(app.dialogs().split('print: ').length, before + 1)
    assert.doesNotMatch(app.dialogs(), /Export as PDF…\(off\)/)
  } finally {
    await app.stop({ keep: false })
  }
})
