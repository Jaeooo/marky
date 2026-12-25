const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { countLines, countText, pageSize, plainValue, shortSize } = loadTs(
  resolve('src/renderer/src/info/details.ts')
)
const { readPdfInfo } = loadTs(resolve('src/renderer/src/info/pdf-info.ts'), {
  'pdfjs-dist': {
    PDFDateString: { toDateObject: (value) => (value.startsWith('D:') ? new Date(0) : null) },
    PermissionFlag: { PRINT: 4, COPY: 16, MODIFY_CONTENTS: 8 }
  }
})
const plain = (value) => JSON.parse(JSON.stringify(value))

/** The main module, as the page behind `sender` would reach it. */
function main(path, password = false) {
  const handlers = {}
  const shown = []
  const register = (name, fn) => (handlers[name] = fn)
  const module = loadTs(resolve('src/main/document-info.ts'), {
    electron: {
      ipcMain: { handle: register, on: register },
      shell: { showItemInFolder: (value) => shown.push(value) }
    },
    './convert': { CONVERT_EXTENSIONS: ['docx', 'docm', 'ppsx', 'xlsx', 'csv', 'epub'] },
    './docs': {
      openDocs: new Map([[7, path]]),
      PDF_EXT: /\.pdf$/i,
      senderDoc: (e) => (e.sender === 'page' ? { id: 7 } : undefined)
    },
    './pdf-file': { filePasswords: new Map(password ? [[path, 'x']] : []) }
  })
  module.registerDocumentInfo()
  return { ...module, handlers, shown }
}

test('words, characters and lines are counted as word processors do', () => {
  assert.deepEqual(plain(countText(['물결을 읽는 법', 'Two words — here.'])), {
    words: 6,
    characters: 25,
    letters: 20
  })
  assert.equal(countText(['漢字とかな mixed']).words, 6)
  assert.equal(countText(['- * --- …']).words, 0)
  assert.deepEqual(plain(countText(['물결'.normalize('NFD'), '😀'])), {
    words: 1,
    characters: 3,
    letters: 3
  })
  assert.deepEqual(plain(countText(['a\r\n\nb'])), { words: 2, characters: 2, letters: 2 })
  assert.deepEqual(['', 'a', 'a\n', 'a\r\nb', 'a\n\n'].map(countLines), [0, 1, 1, 2, 2])
})

test('a run without spaces is counted in one pass', () => {
  const start = performance.now()
  assert.equal(countText(['-'.repeat(200_000)]).words, 0)
  assert.ok(performance.now() - start < 2000)
})

test('what a PDF says is shown as one short plain line', () => {
  assert.equal(plainValue(' a\n\tb\u0000 \u202ec\u200b '), 'a b c')
  assert.equal(plainValue({ toString: () => 'x' }), '')
  const long = plainValue('가'.repeat(5000))
  assert.equal(long.length, 301)
  assert.ok(long.endsWith('…'))
})

test('page and file sizes', () => {
  assert.deepEqual(plain(pageSize(594.96, 841.92)), { width: 210, height: 297, paper: 'A4' })
  assert.equal(pageSize(842, 595).paper, 'A4')
  assert.equal(pageSize(612, 792).paper, 'Letter')
  assert.deepEqual(plain(pageSize(720, 405)), { width: 254, height: 143 })
  assert.equal(shortSize(350927, 'ko'), '343 KB')
  assert.equal(shortSize(11058, 'en'), '10.8 KB')
  assert.equal(shortSize(5 * 1024 ** 4, 'en'), '5,120 GB')
})

test('PDF details survive missing and damaged metadata', async () => {
  const doc = {
    numPages: 3,
    getMetadata: async () => ({
      info: { Title: 'T', Author: 5, CreationDate: 'soon', EncryptFilterName: 'Standard' }
    }),
    getPermissions: async () => [8],
    getPage: async () => ({ getViewport: () => ({ width: 595, height: 842 }) })
  }
  const info = plain(await readPdfInfo(doc))
  assert.equal(info.title, 'T')
  assert.equal(info.author, '')
  assert.equal(info.created, null)
  assert.equal(info.encrypted, true)
  assert.deepEqual(info.forbidden, ['print', 'copy'])
  const bare = await readPdfInfo({
    ...doc,
    getMetadata: async () => Promise.reject(new Error('bad')),
    getPermissions: async () => null
  })
  assert.equal(bare.pages, 3)
  assert.equal(bare.encrypted, false)
  assert.equal(bare.forbidden.length, 0)
})

test('main tells a page about its own open document only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-info-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, '글.md')
  writeFileSync(path, 'abc')
  const { handlers, shown } = main(path)
  const info = await handlers['document:info']({ sender: 'page' }, '/etc/passwd')
  assert.equal(info.path, path)
  assert.equal(info.name, '글.md')
  assert.equal(info.folder, dir)
  assert.equal(info.kind, 'markdown')
  assert.equal(info.size, 3)
  assert.equal(info.password, false)
  assert.equal(await handlers['document:info']({ sender: 'guest' }), null)
  handlers['document:show-in-folder']({ sender: 'guest' })
  handlers['document:show-in-folder']({ sender: 'page' }, '/etc/passwd')
  assert.deepEqual(shown, [path])
  rmSync(path)
  assert.equal((await handlers['document:info']({ sender: 'page' })).size, undefined)
})

test('every kind of file has a name', () => {
  const { documentKind } = main('/a.pdf', true)
  const kinds = { 'a.PDF': 'pdf', 'a.md': 'markdown', 'a.txt': 'text', 'a.ts': 'code' }
  Object.assign(kinds, {
    'a.ipynb': 'notebook',
    'a.htm': 'html',
    'a.docx': 'word',
    'a.docm': 'word',
    'a.ppsx': 'slides'
  })
  Object.assign(kinds, { 'a.csv': 'sheet', 'a.epub': 'ebook', 'a.png': 'image', 'a.mp3': 'media' })
  for (const [name, kind] of Object.entries(kinds)) {
    assert.equal(documentKind(`/x/${name}`), kind)
    for (const locale of ['en', 'ko'])
      assert.ok(require(`../src/shared/locales/${locale}.json`).info.kinds[kind])
  }
})
