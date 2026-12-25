const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join, resolve } = require('node:path')
const { test } = require('node:test')
const JSZip = require('jszip')
const loadTs = require('./helpers/load-ts.cjs')
// The test loader compiles to CommonJS without interop, so the default import is given here.
const { convertToHtml, convertToText } = loadTs(resolve('src/main/convert.ts'), {
  jszip: { default: JSZip }
})

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'muni-convert-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('an EPUB becomes one page of its chapters, and entries that climb out of the folder are not written', async (t) => {
  const dir = workspace(t)
  const zip = new JSZip()
  zip.file(
    'META-INF/container.xml',
    '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
  )
  zip.file(
    'OEBPS/content.opf',
    '<package><manifest><item id="c1" href="one.xhtml"/><item id="c2" href="two.xhtml"/></manifest>' +
      '<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'
  )
  zip.file('OEBPS/one.xhtml', '<html><body><p>First chapter</p></body></html>')
  zip.file('OEBPS/two.xhtml', '<html><body><p>Second chapter</p></body></html>')
  zip.file('../../escaped.txt', 'out')
  zip.file('OEBPS\\..\\..\\escaped-win.txt', 'out')
  const book = join(dir, 'book.epub')
  writeFileSync(book, await zip.generateAsync({ type: 'nodebuffer' }))

  const page = await convertToHtml(book, dir)
  const html = readFileSync(page, 'utf8')
  assert.ok(html.indexOf('First chapter') < html.indexOf('Second chapter'))
  assert.ok(page.startsWith(join(dir, 'marky-preview')))
  assert.equal(await convertToText(book), 'First chapter\n\nSecond chapter')
  // Nothing landed above the book's own folder.
  const bookDir = dirname(dirname(page))
  assert.equal(existsSync(join(bookDir, '..', 'escaped.txt')), false)
  assert.equal(existsSync(join(bookDir, '..', '..', 'escaped.txt')), false)
  assert.equal(existsSync(join(dir, 'escaped.txt')), false)
  assert.equal(existsSync(join(dir, 'escaped-win.txt')), false)
})

test('a spreadsheet becomes a table, with cell text escaped', async (t) => {
  const dir = workspace(t)
  const sheet = join(dir, 'data.csv')
  writeFileSync(sheet, 'name,note\nA,<b>bold</b>\n')
  const html = readFileSync(await convertToHtml(sheet, dir), 'utf8')
  assert.match(html, /<table/)
  assert.ok(!html.includes('<b>bold</b>'))
})
