const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { errorText, updateErrorText, ERROR_TEXT_KEYS } = loadTs(resolve('src/main/error-text.ts'))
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

test('a failed update check names the connection, or the first line of the error', () => {
  assert.equal(updateErrorText(new Error('net::ERR_INTERNET_DISCONNECTED'), t), 'updater.offline')
  assert.equal(updateErrorText(new Error('getaddrinfo ENOTFOUND github.com'), t), 'updater.offline')
  assert.equal(
    updateErrorText(new Error('404 Not Found\nHeaders: {...}'), t),
    'dialog.unexpected|404 Not Found'
  )
})

test('every sentence exists in every language', () => {
  for (const name of ['en', 'ko']) {
    const locale = require(`../src/shared/locales/${name}.json`)
    for (const key of ERROR_TEXT_KEYS) {
      const [group, entry] = key.split('.')
      assert.ok(locale[group][entry], `${name}: ${key}`)
    }
  }
})
