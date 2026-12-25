const assert = require('node:assert/strict')
const { createCipheriv, createHash, getCiphers, pbkdf2Sync } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join, resolve } = require('node:path')
const { test } = require('node:test')
const { deflateRawSync } = require('node:zlib')
const { argon2id } = require('hash-wasm')
const JSZip = require('jszip')
const XLSX = require('xlsx')
const loadTs = require('./helpers/load-ts.cjs')

const ODT = 'odf-kit/odt/to-html'
const load = async () =>
  loadTs(
    resolve('src/main/convert.ts'),
    { jszip: { default: JSZip }, [ODT]: await import(ODT), reamkit: await import('reamkit') },
    { Uint8Array }
  )

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'muni-words-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return (name, data) => {
    writeFileSync(join(dir, name), data)
    return join(dir, name)
  }
}

const text = (body) =>
  `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3"><office:automatic-styles><style:style style:name="T1" style:family="text"><style:text-properties style:font-weight-asian="bold"/></style:style></office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`

function odt(body) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text')
  zip.file('content.xml', text(body))
  zip.file('META-INF/manifest.xml', '<manifest:manifest/>')
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** Locks each file of an OpenDocument file, the way LibreOffice did (old) and does (new). */
async function lock(data, password, old) {
  const zip = await JSZip.loadAsync(data)
  const sum = old ? 'sha1' : 'sha256'
  const salt = Buffer.alloc(16, 7)
  const iv = Buffer.alloc(old ? 8 : 16, 9)
  const size = old ? 16 : 32
  const start = createHash(sum).update(password).digest()
  const key = pbkdf2Sync(start, salt, 1024, size, 'sha1')
  const base64 = (bytes) => bytes.toString('base64')
  let entries = '<manifest:file-entry manifest:full-path="/" manifest:media-type="x"/>'
  for (const name of Object.keys(zip.files).filter((name) =>
    /^(content|styles)\.xml$/.test(name)
  )) {
    const packed = deflateRawSync(await zip.file(name).async('nodebuffer'))
    const cipher = createCipheriv(old ? 'bf-cfb' : 'aes-256-cbc', key, iv)
    zip.file(name, Buffer.concat([cipher.update(packed), cipher.final()]))
    const checksum = createHash(sum).update(packed.subarray(0, 1024)).digest()
    entries += `<manifest:file-entry manifest:full-path="${name}" manifest:media-type="text/xml"><manifest:encryption-data manifest:checksum-type="${old ? 'SHA1/1K' : 'urn:x#sha256-1k'}" manifest:checksum="${base64(checksum)}"><manifest:algorithm manifest:algorithm-name="${old ? 'Blowfish CFB' : 'http://www.w3.org/2001/04/xmlenc#aes256-cbc'}" manifest:initialisation-vector="${base64(iv)}"/><manifest:key-derivation manifest:key-derivation-name="PBKDF2" manifest:key-size="${size}" manifest:iteration-count="1024" manifest:salt="${base64(salt)}"/><manifest:start-key-generation manifest:start-key-generation-name="${old ? 'SHA1' : 'http://www.w3.org/2000/09/xmldsig#sha256'}" manifest:key-size="${start.length}"/></manifest:encryption-data></manifest:file-entry>`
  }
  zip.file('META-INF/manifest.xml', `<manifest:manifest>${entries}</manifest:manifest>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** Locks the whole file, as LibreOffice does since 24.2. */
async function lockWhole(data, password) {
  const [salt, iv] = [Buffer.alloc(16, 7), Buffer.alloc(12, 9)]
  const key = await argon2id({
    password: createHash('sha256').update(password).digest(),
    salt,
    iterations: 1,
    memorySize: 64,
    parallelism: 4,
    hashLength: 32,
    outputType: 'binary'
  })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const text = Buffer.concat([iv, cipher.update(deflateRawSync(data)), cipher.final()])
  const zip = new JSZip()
  zip.file('encrypted-package', Buffer.concat([text, cipher.getAuthTag()]))
  zip.file(
    'META-INF/manifest.xml',
    `<manifest:file-entry manifest:full-path="encrypted-package"><manifest:encryption-data><manifest:algorithm manifest:algorithm-name="http://www.w3.org/2009/xmlenc11#aes256-gcm" manifest:initialisation-vector="${iv.toString('base64')}"/><manifest:start-key-generation manifest:start-key-generation-name="http://www.w3.org/2001/04/xmlenc#sha256" manifest:key-size="32"/><manifest:key-derivation manifest:key-derivation-name="urn:x:argon2id" loext:argon2-iterations="1" loext:argon2-memory="64" loext:argon2-lanes="4" manifest:salt="${salt.toString('base64')}" manifest:key-size="32"/></manifest:encryption-data></manifest:file-entry>`
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('an OpenDocument text keeps its headings and its own words for a date', async (t) => {
  const { convertToHtml, convertToText } = await load()
  const path = folder(t)(
    'a.odt',
    await odt(
      '<text:h text:outline-level="2">물결</text:h><text:p><text:span text:style-name="T1">관측</text:span><office:annotation office:name="a"><text:p>memo</text:p></office:annotation> <office:annotation-end office:name="a"/><text:date text:date-value="2026-12-25T00:00:00">12월 25일</text:date><office:annotation office:name="b"><text:p>memo</text:p></office:annotation></text:p>'
    )
  )
  assert.equal(await convertToText(path), '물결\n\n관측 12월 25일')
  const page = readFileSync(await convertToHtml(path, dirname(path)), 'utf8')
  assert.match(page, /<h2[^>]*>물결<\/h2>/)
  assert.match(page, /<strong>관측<\/strong>/)
  assert.match(page, /default-src 'none'/)
})

test('locked OpenDocument files open with their password', async (t) => {
  const { convertToText } = await load()
  const save = folder(t)
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['물결 관측']]), 'a')
  const files = {
    'a.odt': await odt('<text:p>물결 관측</text:p>'),
    'a.ods': XLSX.write(book, { type: 'buffer', bookType: 'ods' })
  }
  // Electron has Blowfish; Node has it only with an old OpenSSL.
  const kinds = [lockWhole, lock]
  if (getCiphers().includes('bf-cfb')) kinds.push((data, password) => lock(data, password, true))
  for (const [name, data] of Object.entries(files))
    for (const kind of kinds) {
      const path = save(name, await kind(data, '비밀 1!'))
      await assert.rejects(convertToText(path), { message: 'locked' })
      await assert.rejects(convertToText(path, 'no'), { message: 'locked' })
      assert.equal((await convertToText(path, '비밀 1!')).trim(), '물결 관측')
    }
})

test('a .doc file is read by what is in it, not by its name', async (t) => {
  const { convertToText } = await load()
  const save = folder(t)
  assert.equal(await convertToText(save('a.doc', '{\\rtf1 waves\\par}')), 'waves')
  const page = '\ufeff<html><body><p>물결</p><script>no()</script></body></html>'
  assert.equal(await convertToText(save('b.doc', page)), '물결')
  await assert.rejects(convertToText(save('c.doc', 'only words')), /Unknown kind/)
})
