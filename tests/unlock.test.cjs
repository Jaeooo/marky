const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const rhwp = require('@rhwp/core')
const office = require('officecrypto-tool')
const XLSX = require('xlsx')
const loadTs = require('./helpers/load-ts.cjs')
const { convertToText, readUnlocked } = loadTs(resolve('src/main/convert.ts'), {
  '@rhwp/core': { ...rhwp, initSync: () => {} }
})

test('files with a password open with it, and say when it is missing or wrong', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-unlock-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const save = (name, data) => {
    writeFileSync(join(dir, name), data)
    return join(dir, name)
  }
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['물결 관측']]), 'a')
  const sheet = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })

  rhwp.initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) })
  const hwp = rhwp.HwpDocument.createEmpty()
  hwp.createBlankDocument()
  hwp.insertText(0, 0, 0, '물결 관측')

  const password = '비밀 1!'
  for (const path of [
    save('new.xlsx', office.encrypt(sheet, { password })),
    save('2007.xlsx', office.encrypt(sheet, { password, type: 'standard' })),
    save('a.hwp', hwp.exportHwpWithPassword(password)),
    save('a.hwpx', hwp.exportHwpxWithPassword(password))
  ]) {
    await assert.rejects(convertToText(path), { message: 'locked' }, path)
    await assert.rejects(convertToText(path, 'no'), { message: 'locked' }, path)
    assert.equal((await convertToText(path, password)).trim(), '물결 관측', path)
  }

  // Excel opens this one without asking.
  const silent = save('silent.xlsx', office.encrypt(sheet, { password: 'VelvetSweatshop' }))
  assert.match(await convertToText(silent), /물결 관측/)

  // An old workbook needs none, and a password kept from before does no harm.
  const old = save('old.xls', XLSX.write(book, { type: 'buffer', bookType: 'biff8' }))
  assert.match(await convertToText(old), /물결 관측/)
  assert.ok((await readUnlocked(old, 'x')).equals(readFileSync(old)))
})
