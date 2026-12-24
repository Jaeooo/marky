const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { loadPdfOutline } = loadTs(resolve('src/renderer/src/pdf/outline.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

test('flattens nested bookmarks, resolving named and direct destinations', async () => {
  const doc = {
    getOutline: async () => [
      {
        title: 'One',
        dest: 'intro',
        count: -1,
        items: [{ title: 'One.1', dest: [{ num: 7 }], items: [] }]
      },
      { title: 'Dead link', dest: null, items: [{ title: 'Kept child', dest: [2], items: [] }] }
    ],
    getDestination: async (name) => (name === 'intro' ? [{ num: 1 }] : null),
    getPageIndex: async (ref) => ref.num - 1
  }
  assert.deepEqual(plain(await loadPdfOutline(doc)), [
    { id: 'pdf-outline-0', text: 'One', level: 1, page: 1, folded: true },
    { id: 'pdf-outline-1', text: 'One.1', level: 2, page: 7, folded: false },
    { id: 'pdf-outline-2', text: 'Kept child', level: 2, page: 3, folded: false }
  ])
})

test('a PDF without bookmarks has an empty outline', async () => {
  assert.deepEqual(plain(await loadPdfOutline({ getOutline: async () => null })), [])
})
