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
  // Korean, as today's programs save it and as Excel did.
  for (const data of ['"이름",값\n가,1\n', Buffer.from([0xb0, 0xa1, 0x2c, 0x31, 0x0a])]) {
    writeFileSync(sheet, data)
    assert.match(readFileSync(await convertToHtml(sheet, dir), 'utf8'), />가</)
  }
})

const outlineOf = (html) =>
  JSON.parse(
    /<meta name="muni-outline" content="([^"]*)">/
      .exec(html)[1]
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
  )

async function bookWith(dir, manifest, files) {
  const zip = new JSZip()
  zip.file('META-INF/container.xml', '<rootfile full-path="O/content.opf"/>')
  zip.file(
    'O/content.opf',
    `<manifest>${manifest}<item id="c1" href="t/one.xhtml"/><item id="c2" href="t/two.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine>`
  )
  for (const name of ['one', 'two']) zip.file(`O/t/${name}.xhtml`, `<body><p>${name}</p></body>`)
  for (const [name, text] of Object.entries(files)) zip.file(name, text)
  const book = join(dir, 'book.epub')
  writeFileSync(book, await zip.generateAsync({ type: 'nodebuffer' }))
  return readFileSync(await convertToHtml(book, dir), 'utf8')
}

const outlineWith = async (...book) => outlineOf(await bookWith(...book))

test('an EPUB 3 keeps its table of contents: levels, parts without a link, places in a chapter', async (t) => {
  const outline = await outlineWith(
    workspace(t),
    '<item id="n" href="nav.xhtml" properties="nav"/>',
    {
      'O/nav.xhtml':
        '<nav epub:type="toc"><ol><li><span>Part</span><ol><li><a href="t/one.xhtml">Wind &amp; <i>waves</i></a></li>' +
        '<li><a href="t/two.xhtml#s%201">Sand</a></li></ol></li></ol></nav>' +
        '<nav epub:type="landmarks"><ol><li><a href="t/one.xhtml">Start</a></li></ol></nav>'
    }
  )
  assert.deepEqual(outline, [
    ['Part', 1, -1, ''],
    ['Wind & waves', 2, 0, ''],
    ['Sand', 2, 1, 's 1']
  ])
})

test('an older EPUB keeps the contents of its NCX file, and a book without contents has none', async (t) => {
  const ncx = '<item id="x" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
  const point = (text, src, inner = '') =>
    `<navPoint id="p"><navLabel><text>${text}</text></navLabel><content src="${src}"/>${inner}</navPoint>`
  const outline = await outlineWith(workspace(t), ncx, {
    'O/toc.ncx': `<docTitle><text>Book</text></docTitle><navMap>${point('One', 't/one.xhtml', point('Inner', 't/one.xhtml#a'))}${point('Two', 't/two.xhtml')}</navMap>`
  })
  assert.deepEqual(outline, [
    ['One', 1, 0, ''],
    ['Inner', 2, 0, 'a'],
    ['Two', 1, 1, '']
  ])
  assert.deepEqual(await outlineWith(workspace(t), '', {}), [])
  assert.deepEqual(await outlineWith(workspace(t), ncx, { 'O/toc.ncx': '<navMap></navMap>' }), [])
})

test('links between the chapters of an EPUB lead into the one page', async (t) => {
  const html = await bookWith(workspace(t), '', {
    'O/t/one.xhtml':
      '<body><a class="x" href="two.xhtml">a</a><a href=\'two.xhtml#n%201\'>b</a><a href="#s1">c</a>' +
      '<a href="https://example.com/two.xhtml">d</a><a href="100%.xhtml">e</a><img src="two.xhtml"></body>'
  })
  assert.deepEqual(
    [...html.matchAll(/ (?:href|src)="([^"]*)"/g)].map((match) => match[1]),
    [
      '#muni-chapter-1:',
      '#muni-chapter-1:n%201',
      '#muni-chapter-0:s1',
      'https://example.com/two.xhtml',
      '100%.xhtml',
      'two.xhtml'
    ]
  )
})
