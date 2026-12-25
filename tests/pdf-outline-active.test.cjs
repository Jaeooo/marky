const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')
const { activeOutlineId } = loadTs(resolve('src/renderer/src/pdf/outline.ts'))

test('the current outline entry is the last one starting on or before the page', () => {
  const pages = new Map([
    ['intro', 1],
    ['part', 3],
    ['chapter', 3],
    ['appendix', 20],
    ['index', 9]
  ])
  assert.equal(activeOutlineId(pages, 1), 'intro')
  assert.equal(activeOutlineId(pages, 3), 'chapter')
  assert.equal(activeOutlineId(pages, 12), 'index')
  assert.equal(activeOutlineId(pages, 25), 'appendix')
  assert.equal(activeOutlineId(new Map([['late', 5]]), 2), null)
  assert.equal(activeOutlineId(new Map(), 2), null)
})
