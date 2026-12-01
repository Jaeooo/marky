const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { isCompletePdf } = loadTs(resolve('src/main/pdf-file.ts'))

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

test('a PDF still being copied is not reloaded until its end marker arrives', () => {
  assert.equal(isCompletePdf(pdf), true)
  assert.equal(isCompletePdf(Buffer.from(pdf.toString().replace(/\n$/, ''))), true)
  assert.equal(isCompletePdf(Buffer.concat([pdf, Buffer.alloc(500)])), true)
  assert.equal(isCompletePdf(pdf.subarray(0, pdf.length - 4)), false)
  assert.equal(isCompletePdf(pdf.subarray(0, 20)), false)
  assert.equal(isCompletePdf(Buffer.alloc(0)), false)
  // The marker must be near the end: an early revision's %%EOF does not mean the copy finished.
  assert.equal(isCompletePdf(Buffer.concat([pdf, Buffer.alloc(2048, 'x')])), false)
})
