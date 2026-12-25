const assert = require('node:assert/strict')
const { copyFileSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const JSZip = require('jszip')
const loadTs = require('./helpers/load-ts.cjs')
const { convertToText, sheetsPage } = loadTs(resolve('src/main/convert.ts'), {
  jszip: { default: JSZip }
})

test('slides are read in the order of the deck, with the words of their diagrams', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-slides-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const zip = new JSZip()
  const words = (text) => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`
  zip.file(
    'ppt/presentation.xml',
    '<p:sldIdLst><p:sldId id="256" r:id="rId7"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst>'
  )
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<Relationship Id="rId3" Target="slides/slide1.xml"/><Relationship Target="/ppt/slides/slide2.xml" Id="rId7"/>'
  )
  zip.file('ppt/slides/slide1.xml', words('Last'))
  zip.file(
    'ppt/slides/slide2.xml',
    `${words('Waves</a:t></a:r><a:r><a:t> &amp; wind')}<a:p><a:endParaRPr/></a:p>`
  )
  zip.file(
    'ppt/slides/_rels/slide2.xml.rels',
    '<Relationship Id="rId1" Target="../diagrams/data1.xml"/>'
  )
  zip.file('ppt/diagrams/data1.xml', words('In a diagram'))
  const deck = join(dir, 'deck.pptx')
  writeFileSync(deck, await zip.generateAsync({ type: 'nodebuffer' }))
  assert.equal(await convertToText(deck), 'Waves & wind\nIn a diagram\n\nLast')
  for (const name of ['show.ppsx', 'macros.pptm', 'both.PPSM']) {
    copyFileSync(deck, join(dir, name))
    assert.equal(await convertToText(join(dir, name)), await convertToText(deck))
  }
})

test('a page of sheets prints one to a page and gets smaller in a narrow window', () => {
  const html = sheetsPage(
    'a<b.pptx',
    '<section class="sheet"></section>',
    { width: 960, height: 540 },
    [['"One"', 1, 0, '']]
  )
  assert.match(html, /<title>a&lt;b\.pptx<\/title>/)
  assert.match(html, /content="\[\[&quot;\\&quot;One\\&quot;&quot;,1,0,&quot;&quot;\]\]"/)
  assert.match(html, /@page \{ size: 960px 540px; margin: 0; \}/)
  const zooms = [...html.matchAll(/max-width: (\d+)px\) \{ \.sheet \{ zoom: ([\d.]+)/g)]
  assert.ok(zooms.length > 10)
  // Each still fits at the narrow end of its step.
  for (const [, room, zoom] of zooms) assert.ok(960 * zoom <= room - 40)
})
