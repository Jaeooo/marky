const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { errorText, ERROR_TEXT_KEYS } = loadTs(resolve('src/main/error-text.ts'))
const t = (key, values) => (values ? `${key}|${values.detail}` : key)
const fail = (code) => Object.assign(new Error('raw'), { code })

test('system errors read as sentences; the wording depends on reading or writing', () => {
  assert.equal(errorText(fail('ENOENT'), t), 'dialog.fileNotFound')
  assert.equal(errorText(fail('EPERM'), t), 'dialog.noPermission')
  assert.equal(errorText(fail('EPERM'), t, 'write'), 'dialog.noWritePermission')
  assert.equal(errorText(fail('ENOSPC'), t, 'write'), 'dialog.diskFull')
  assert.equal(errorText(new Error('odd'), t), 'dialog.unexpected|odd')
  assert.equal(errorText('text', t, 'write'), 'dialog.unexpected|text')
  assert.equal(errorText(fail('toString'), t), 'dialog.unexpected|raw')
})

test('every sentence exists in every language', () => {
  for (const name of ['en', 'ko']) {
    const { dialog } = require(`../src/shared/locales/${name}.json`)
    for (const key of ERROR_TEXT_KEYS)
      assert.ok(dialog[key.slice('dialog.'.length)], `${name}: ${key}`)
  }
})
