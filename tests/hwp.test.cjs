const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const rhwp = require('@rhwp/core')
const loadTs = require('./helpers/load-ts.cjs')
const { hwpPage, hwpText } = loadTs(resolve('src/main/hwp.ts'), {
  // Started below: the sandbox of the test cannot hand it its code.
  '@rhwp/core': { ...rhwp, initSync: () => {} }
})

test('a Hangul document opens in both of its formats, with whole words', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-hwp-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const broken = join(dir, 'broken.hwp')
  writeFileSync(broken, 'not a document')
  await assert.rejects(hwpText(broken))

  rhwp.initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) })
  const made = rhwp.HwpDocument.createEmpty()
  made.createBlankDocument()
  made.insertText(0, 0, 0, '물결 관측 <1차> 결과')
  for (const [name, data] of [
    ['a.hwp', made.exportHwp()],
    ['a.hwpx', made.exportHwpx()]
  ]) {
    const path = join(dir, name)
    writeFileSync(path, data)
    assert.equal((await hwpText(path)).trim(), '물결 관측 <1차> 결과')
    const html = await hwpPage(path)
    assert.match(html, /<section class="sheet" id="muni-chapter-0"/)
    assert.ok(html.replace(/<[^>]*>/g, '').includes('물결 관측 &lt;1차&gt; 결과'))
  }
})
