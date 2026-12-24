const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { decodeText } = loadTs(resolve('src/main/text-file.ts'))

test('text is read in the encoding it was saved in', () => {
  assert.equal(decodeText(Buffer.from('한글 abc')), '한글 abc')
  assert.equal(decodeText(Buffer.from('\uFEFF한글')), '한글')
  assert.equal(decodeText(Buffer.from('\uFEFF한글', 'utf16le')), '한글')
  // Electron also knows the syllables only CP949 has; the Node that runs this may not.
  assert.equal(decodeText(Buffer.from([0xc7, 0xd1, 0xb1, 0xdb])), '한글')
  assert.equal(decodeText(Buffer.from([0x61, 0xff, 0xff])), 'a\uFFFD\uFFFD')
  assert.equal(decodeText(Buffer.alloc(0)), '')
})
