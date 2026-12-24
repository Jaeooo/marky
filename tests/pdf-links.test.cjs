const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { resolveDestination, destinationTop } = loadTs(resolve('src/renderer/src/pdf/links.ts'), {
  '../i18n': {}
})
const page = { num: 7, gen: 0 }
const doc = {
  getDestination: async (name) => (name === 'fig' ? [page, { name: 'XYZ' }, 72, 600, null] : null),
  getPageIndex: async (ref) => {
    if (ref !== page) throw new Error('no such page')
    return 4
  }
}
const go = async (dest) => {
  const place = await resolveDestination(doc, dest)
  return place && { ...place }
}

test('a destination is a page and the height it names, in each form a PDF may use', async () => {
  assert.deepEqual(await go('fig'), { page: 5, x: 72, y: 600 })
  assert.deepEqual(await go([page, { name: 'XYZ' }, null, null, null]), { page: 5, x: 0, y: null })
  assert.deepEqual(await go([page, { name: 'FitH' }, 500]), { page: 5, x: 0, y: 500 })
  assert.deepEqual(await go([page, { name: 'FitR' }, 10, 20, 30, 40]), { page: 5, x: 10, y: 40 })
  assert.deepEqual(await go([2, { name: 'Fit' }]), { page: 3, x: 0, y: null })
})

test('a destination that leads nowhere is none', async () => {
  for (const dest of ['gone', [{ num: 1 }, { name: 'Fit' }], [], null, undefined])
    assert.equal(await go(dest), null)
})

test('a height becomes a part of the page, kept inside it', () => {
  const viewport = { height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] }
  assert.equal(destinationTop({ x: 0, y: 600 }, viewport), 0.25)
  assert.equal(destinationTop({ x: 0, y: null }, viewport), 0)
  assert.equal(destinationTop({ x: 0, y: 900 }, viewport), 0)
  assert.equal(destinationTop({ x: 0, y: -50 }, viewport), 1)
})
