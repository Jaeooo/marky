const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { test } = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { MAX_PICTURE_PIXELS } = loadTs(resolve('src/shared/picture.ts'))

/** Loads region-picture.ts with a canvas that notes what is drawn on it. */
function regionPictures(drawn = new Map()) {
  const canvases = []
  const document = {
    createElement: () => {
      const canvas = {
        images: [],
        getContext: () => ({
          canvas,
          fillRect() {},
          drawImage: (_image, x, y) => canvas.images.push([x, y])
        }),
        toBlob: (done) => done({ arrayBuffer: async () => new ArrayBuffer(3) })
      }
      canvases.push(canvas)
      return canvas
    }
  }
  return {
    canvases,
    ...loadTs(
      resolve('src/renderer/src/pdf/region-picture.ts'),
      { './render-page': { drawnPage: (element) => drawn.get(element) } },
      { document, window: { devicePixelRatio: 1 }, Uint8Array }
    )
  }
}

const box = (left, top, right, bottom) => ({ left, top, right, bottom })
const round = (frame) =>
  frame && Object.fromEntries(Object.entries(frame).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]))

test('a part of a page is drawn at 300 dpi whatever the zoom, or as sharp as the screen', () => {
  const { pictureFrame } = regionPictures()
  const page = box(0, 0, 1000, 1000)
  const part = box(100, 100, 300, 200)
  const dpi = (zoom, screen) => pictureFrame(part, [page], zoom, screen).ratio * zoom * 72
  assert.equal(Math.round(dpi(1, 1)), 300)
  assert.equal(Math.round(dpi(0.5, 2)), 300)
  assert.equal(Math.round(dpi(5, 1)), 360)
})

test('a part reaches no further than the pages, and a sliver of one is nothing', () => {
  const { pictureFrame } = regionPictures()
  const pages = [box(100, 0, 500, 300), box(150, 304, 450, 600)]
  assert.deepEqual(round(pictureFrame(box(0, 200, 900, 400), pages, 300 / 72, 1)), {
    ...box(100, 200, 500, 400),
    ratio: 1
  })
  assert.equal(pictureFrame(box(0, 20, 105, 400), [pages[0]], 1, 1), null)
})

test('a large part keeps within the most pixels', () => {
  const { pictureFrame } = regionPictures()
  const poster = box(0, 0, 2384, 3370)
  const { ratio } = pictureFrame(poster, [poster], 1, 1)
  assert.ok(Math.abs(2384 * 3370 * ratio ** 2 - MAX_PICTURE_PIXELS) < 1)
})

test('only the marked part of each page is drawn, where it is on the screen', async () => {
  const drawn = new Map()
  const page = (at) => {
    const element = { querySelector: () => ({ getBoundingClientRect: () => at }) }
    const renders = []
    const viewport = (scale) => ({
      scale,
      width: 72 * scale,
      height: 144 * scale,
      clone: ({ scale }) => viewport(scale)
    })
    drawn.set(element, {
      viewport: viewport(1),
      page: {
        render: (options) => {
          renders.push(options)
          return { promise: Promise.resolve() }
        }
      }
    })
    return { element, renders }
  }
  // On screen at twice the size it was drawn for: a resize not yet settled.
  const at = (left) => ({ ...box(left, 0, left + 144, 288), width: 144, height: 288 })
  const [first, second, third] = [page(at(0)), page(at(150)), page(at(300))]
  const { canvases, regionPicture } = regionPictures(drawn)
  const png = await regionPicture(
    [first.element, second.element, third.element],
    box(72, 144, 222, 216)
  )
  assert.equal(png.length, 3)
  const [picture, left, right] = canvases
  // 150 × 72 px of the screen are 75 × 36 points.
  assert.deepEqual([picture.width, picture.height], [312, 150])
  assert.deepEqual([left.width, left.height], [150, 150])
  assert.deepEqual([right.width, right.height], [150, 150])
  assert.deepEqual(picture.images, [
    [0, 0],
    [162, 0]
  ])
  assert.deepEqual([...first.renders[0].transform], [1, 0, 0, 1, -150, -300])
  assert.equal(Math.round(first.renders[0].viewport.scale * 72), 300)
  assert.deepEqual([...second.renders[0].transform], [1, 0, 0, 1, 0.5, -300])
  assert.equal(third.renders.length, 0)
})

test('only a PNG of a sane size reaches the clipboard', () => {
  const written = []
  const { copyPicture } = loadTs(
    resolve('src/main/copy-picture.ts'),
    {
      electron: {
        clipboard: { writeImage: (image) => written.push(image) },
        nativeImage: { createFromBuffer: (bytes) => ({ isEmpty: () => bytes.length < 30 }) }
      }
    },
    { Uint8Array, DataView, Buffer }
  )
  const png = (width, height, length = 40) => {
    const bytes = Buffer.alloc(length)
    bytes.write('\x89PNG\r\n\x1a\n', 'latin1')
    bytes.writeUInt32BE(width, 16)
    bytes.writeUInt32BE(height, 20)
    return new Uint8Array(bytes)
  }
  assert.equal(copyPicture(png(4096, 4096)), true)
  assert.equal(written.length, 1)
  for (const bad of [
    undefined,
    'data:image/png;base64,',
    new Uint8Array(40),
    png(4097, 4096),
    png(0, 10),
    png(10, 10).slice(0, 20),
    png(10, 10, 25) // does not decode
  ])
    assert.equal(copyPicture(bad), false)
  assert.equal(written.length, 1)
})
