// The stand-in for Node's crypto that the Tauri app's converters use, against Node's own.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { test } = require('node:test')
const { buildSync } = require('esbuild')

const code = buildSync({
  entryPoints: ['src/tauri/node/crypto.ts'],
  bundle: true,
  format: 'cjs',
  write: false
}).outputFiles[0].text
const own = { exports: {} }
new Function('module', 'exports', 'require', code)(own, own.exports, require)
const shim = own.exports

const key = Buffer.from('00112233445566778899aabbccddeeff', 'hex')
const iv = Buffer.from('0102030405060708090a0b0c0d0e0f10', 'hex')
const text = Buffer.from('가나다라 0123456789 abcdefghij klmnop'.padEnd(64, '.')).subarray(0, 64)

test('hashes and derived keys', () => {
  for (const name of ['md5', 'sha1', 'sha256', 'sha384', 'SHA512']) {
    const both = [shim, crypto].map((one) => one.createHash(name).update(text).update('x').digest())
    assert.deepEqual(
      shim
        .createHash(name)
        .update([...text])
        .update('x')
        .digest(),
      both[1]
    )
    assert.deepEqual(both[0], both[1])
    const macs = [shim, crypto].map((one) => one.createHmac(name, key).update(text).digest())
    assert.deepEqual(macs[0], macs[1])
  }
  const keys = [shim, crypto].map((one) => one.pbkdf2Sync('암호', iv, 100, 32, 'sha1'))
  assert.deepEqual(keys[0], keys[1])
})

test('ciphers, in parts as the libraries give them', () => {
  const seal = (name, start, padding) => {
    const cipher = crypto.createCipheriv(name, key, start)
    if (padding === false) cipher.setAutoPadding(false)
    return Buffer.concat([cipher.update(text), cipher.final()])
  }
  const open = (name, start, data, parts) => {
    const cipher = shim.createDecipheriv(name, key, start)
    cipher.setAutoPadding(false)
    const size = data.length / parts
    const out = Array.from({ length: parts }, (_, i) =>
      cipher.update(data.subarray(i * size, (i + 1) * size))
    )
    return Buffer.concat([...out, cipher.final()])
  }
  for (const parts of [1, 2]) {
    assert.deepEqual(open('aes-128-cbc', iv, seal('aes-128-cbc', iv, false), parts), text)
    for (const none of ['', Buffer.alloc(0)])
      assert.deepEqual(open('aes-128-ecb', none, seal('aes-128-ecb', none, false), parts), text)
  }
  const cipher = crypto.createCipheriv('aes-128-gcm', key, iv.subarray(0, 12))
  const sealed = Buffer.concat([cipher.update(text), cipher.final()])
  const gcm = (tag) => {
    const opened = shim.createDecipheriv('aes-128-gcm', key, iv.subarray(0, 12))
    opened.setAuthTag(tag)
    return Buffer.concat([opened.update(sealed), opened.final()])
  }
  assert.deepEqual(gcm(cipher.getAuthTag()), text)
  assert.throws(() => gcm(Buffer.alloc(16)))
})
