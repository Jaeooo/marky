const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { Highlights } = loadTs(resolve('src/main/highlights.ts'), { crypto: require('node:crypto') })
const { locateHighlight, normalizeNewHighlight } = loadTs(resolve('src/shared/highlight.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

test('a repeated phrase is found where its surroundings match', () => {
  const content = 'the cat sat. the cat ran. the cat hid.'
  const second = { text: 'the cat', prefix: 'sat. ', suffix: ' ran.' }
  assert.equal(locateHighlight(content, second), content.indexOf('the cat ran'))
  assert.equal(locateHighlight(content, { text: 'the cat', prefix: '', suffix: ' hid.' }), 26)
  assert.equal(locateHighlight(content, { text: 'gone', prefix: '', suffix: '' }), -1)
})

test('highlight input is validated', () => {
  assert.equal(normalizeNewHighlight({ text: '  ', prefix: '', suffix: '' }), null)
  assert.equal(normalizeNewHighlight({ text: 'x'.repeat(10_001), prefix: '', suffix: '' }), null)
  assert.equal(normalizeNewHighlight({ text: 'ok', prefix: 1, suffix: '' }), null)
  assert.deepEqual(
    plain(normalizeNewHighlight({ text: 'ok', prefix: 'a', suffix: 'b', extra: 1 })),
    {
      text: 'ok',
      prefix: 'a',
      suffix: 'b'
    }
  )
})

test('a PDF highlight keeps its page, and the list is in reading order', () => {
  const { byPlace } = loadTs(resolve('src/shared/highlight.ts'))
  const fields = { text: 'ok', prefix: '', suffix: '', page: 3, start: 7 }
  assert.deepEqual(plain(normalizeNewHighlight(fields)), fields)
  assert.equal(normalizeNewHighlight({ ...fields, page: 0 }).page, undefined)
  const list = [
    { id: 'c', page: 2, start: 1, createdAt: 1 },
    { id: 'b', page: 1, start: 9, createdAt: 2 },
    { id: 'a', page: 1, start: 3, createdAt: 3 }
  ]
  assert.equal(
    list
      .sort(byPlace)
      .map((item) => item.id)
      .join(''),
    'abc'
  )
})

test('adds and removes per file and survives a restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'muni-highlights-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = join(dir, 'highlights.json')
  const highlights = new Highlights(store)
  highlights.add('/a.md', { text: 'one', prefix: '', suffix: '' })
  highlights.add('/a.md', { text: 'two', prefix: '', suffix: '' })
  highlights.add('/b.md', { text: 'other', prefix: '', suffix: '' })
  const reloaded = new Highlights(store)
  assert.deepEqual(plain(reloaded.list('/a.md').map((h) => h.text)), ['one', 'two'])
  reloaded.remove('/a.md', reloaded.list('/a.md')[0].id)
  assert.deepEqual(plain(new Highlights(store).list('/a.md').map((h) => h.text)), ['two'])
  assert.deepEqual(plain(new Highlights(store).list('/b.md').map((h) => h.text)), ['other'])
})
