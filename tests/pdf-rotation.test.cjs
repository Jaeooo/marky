const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const stored = new Map()
const localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value)
}
const { savedRotation, saveRotation, addRotation, turnPoint, turnSize, rotatedBoxes, placeIn } =
  loadTs(resolve('src/renderer/src/pdf/rotation.ts'), {}, { localStorage })
const { pageViewport } = loadTs(resolve('src/renderer/src/pdf/viewport.ts'))
const { normalizeReadingPosition } = loadTs(resolve('src/shared/reading-position.ts'))
const plain = (value) => JSON.parse(JSON.stringify(value))

/** A real page: pdf.js does not export its viewport. */
async function pageOf(view, rotate) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[${view.join(' ')}]/Rotate ${rotate}>>endobj
trailer<</Root 1 0 R>>`
  const doc = await getDocument({ data: new TextEncoder().encode(pdf), verbosity: 0 }).promise
  return doc.getPage(1)
}

test('the reader turns a page on top of its own rotation', async () => {
  for (const own of [0, 90, 180, 270]) {
    const page = await pageOf([10, 20, 210, 420], own)
    const boxOf = (by) => rotatedBoxes({ getPage: async () => page }, undefined, by)
    const upright = pageViewport(page, 2)
    assert.equal(boxOf(0), undefined)
    for (const by of [90, 180, 270]) {
      const turned = pageViewport(page, 2, await boxOf(by)(1))
      assert.equal(turned.rotation, (own + by) % 360)
      assert.deepEqual(
        [turned.width, turned.height],
        [...turnSize([upright.width, upright.height], by)]
      )
      // A point of the paper is where turning the picture puts it.
      const at = (viewport) => {
        const [x, y] = viewport.convertToViewportPoint(60, 320)
        return [x / viewport.width, y / viewport.height]
      }
      const expected = turnPoint(at(upright), by)
      at(turned).forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9))
    }
  }
})

test('the part without margins turns too', async () => {
  const boxOf = rotatedBoxes({}, async (page) => [page, 2, 3, 4], 270)
  assert.deepEqual(plain(await boxOf(1)), [1, 2, 3, 4, 270])
})

test('four turns end where they began', () => {
  let rotation = 0
  let point = [0.2, 0.7]
  for (let i = 0; i < 4; i++) {
    rotation = addRotation(rotation, 90)
    point = turnPoint(point, 90)
  }
  assert.equal(rotation, 0)
  point.forEach((value, i) => assert.ok(Math.abs(value - [0.2, 0.7][i]) < 1e-9))
  assert.equal(addRotation(90, 270), 0)
})

test('the rotation is kept for each file, the last 500 of them', () => {
  saveRotation('/a.pdf', 90)
  saveRotation('/b.pdf', 180)
  assert.deepEqual([savedRotation('/a.pdf'), savedRotation('/b.pdf')], [90, 180])
  saveRotation('/a.pdf', 0)
  assert.equal(savedRotation('/a.pdf'), 0)
  assert.equal(JSON.parse(stored.get('pdfRotations')).length, 1)
  for (let i = 0; i < 500; i++) saveRotation(`/${i}.pdf`, 270)
  assert.equal(savedRotation('/b.pdf'), 0)
  assert.equal(savedRotation('/0.pdf'), 270)
  for (const damaged of ['{', '{}', '[1,null,["/a.pdf",45]]']) {
    stored.set('pdfRotations', damaged)
    assert.equal(savedRotation('/a.pdf'), 0)
  }
})

test('a place from before a turn leads to its page only', () => {
  const place = { zoom: 1, scrollTop: 900, scrollLeft: 5, page: 3 }
  assert.equal(placeIn(0, place), place)
  assert.deepEqual(plain(placeIn(90, place)), { ...place, scrollTop: 0, scrollLeft: 0 })
  const turned = { ...place, rotation: 90 }
  assert.deepEqual(plain(normalizeReadingPosition(turned)), turned)
  assert.deepEqual(plain(normalizeReadingPosition({ ...place, rotation: 45 })), place)
  assert.deepEqual(plain(normalizeReadingPosition({ ...place, rotation: 0 })), place)
})
