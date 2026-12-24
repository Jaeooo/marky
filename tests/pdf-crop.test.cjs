const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { inkBounds, unite, cropper } = loadTs(
  resolve('src/renderer/src/pdf/crop.ts'),
  {},
  {
    document: {
      createElement: () => {
        const canvas = {
          getContext: () => ({
            canvas,
            getImageData: (_x, _y, width, height) => ({ data: paint(width, height, canvas.ink) })
          })
        }
        return canvas
      }
    }
  }
)

/** White pixels with a black box at [left, top, right, bottom], in parts of the page. */
function paint(width, height, ink) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255)
  if (!ink) return pixels
  for (let y = Math.round(ink[1] * height); y < Math.round(ink[3] * height); y++)
    for (let x = Math.round(ink[0] * width); x < Math.round(ink[2] * width); x++)
      pixels[(y * width + x) * 4] = 0
  return pixels
}

/** A document of 600 × 800 pages with ink where each says. */
function documentOf(inks) {
  const pages = inks.map((ink) => ({
    view: [0, 0, 600, 800],
    rotate: 0,
    getViewport: ({ scale }) => ({
      width: 600 * scale,
      height: 800 * scale,
      convertToPdfPoint: (x, y) => [x / scale, 800 - y / scale]
    }),
    render: ({ canvasContext }) => {
      canvasContext.canvas.ink = ink
      return { promise: Promise.resolve() }
    }
  }))
  return { numPages: pages.length, getPage: async (n) => pages[n - 1] }
}

test('ink is found to the pixel, and an empty page has none', () => {
  assert.deepEqual([...inkBounds(paint(100, 50, [0.1, 0.2, 0.5, 0.8]), 100, 50)], [10, 10, 50, 40])
  assert.equal(inkBounds(paint(20, 20), 20, 20), null)
  assert.deepEqual(
    [
      ...unite([
        [1, 5, 8, 9],
        [2, 3, 7, 12]
      ])
    ],
    [1, 3, 8, 12]
  )
})

test('pages share one box, and one with ink outside it is not cut', async () => {
  const text = [0.2, 0.2, 0.8, 0.8]
  const inks = Array.from({ length: 40 }, () => text)
  inks[0] = [0.02, 0.2, 0.8, 0.8] // One odd page of the sample keeps its margin to itself.
  inks[1] = [0.05, 0.3, 0.95, 0.6] // Page 2 is not in the sample.
  inks[2] = undefined // Nor is page 3, an empty one.
  const boxOf = cropper(documentOf(inks))
  const usual = await boxOf(20)
  assert.ok(usual[0] > 90 && usual[0] < 120 && usual[2] > 480 && usual[2] < 510)
  assert.deepEqual([...(await boxOf(3))], [...usual])
  assert.ok((await boxOf(1))[0] <= 12)
  const wide = await boxOf(2)
  assert.ok(wide[0] <= 30 && wide[2] >= 570)
  assert.deepEqual([wide[1], wide[3]], [usual[1], usual[3]])
})

test('ink to the edges, and a document with none, leave the pages whole', async () => {
  assert.deepEqual([...(await cropper(documentOf([[0, 0, 1, 1]]))(1))], [0, 0, 600, 800])
  assert.equal(await cropper(documentOf([undefined, undefined]))(2), undefined)
})
