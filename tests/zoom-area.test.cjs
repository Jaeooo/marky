const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const test = require('node:test')
const loadTs = require('./helpers/load-ts.cjs')

const { findAreas, nearestArea } = loadTs(resolve('src/renderer/src/pdf/page-areas.ts'))
const { fitRatio, scrollToArea, AREA_PAD } = loadTs(resolve('src/renderer/src/pdf/zoom-area.ts'))
const { nextZoomIndex, DOCUMENT_ZOOM_STEPS } = loadTs(resolve('src/shared/zoom.ts'))
const { scalePages, resizeWatch } = loadTs(resolve('src/renderer/src/pdf/stand-in.ts'))

const [W, H] = [480, 640]

/** A page with these boxes of ink, each [left, top, right, bottom] in pixels. */
function page(...boxes) {
  const pixels = new Uint8Array(W * H)
  for (const [left, top, right, bottom] of boxes)
    for (let y = top; y < bottom; y++) pixels.fill(1, y * W + left, y * W + right)
  return findAreas({ pixels, width: W, height: H })
}
/** Lines of text: 6 px high, every 9 px. */
const lines = (left, top, right, bottom) =>
  Array.from({ length: Math.floor((bottom - top) / 9) }, (_, i) => [
    left,
    top + i * 9,
    right,
    top + i * 9 + 6
  ])
const px = ({ left, top, right, bottom }) =>
  [left * W, top * H, right * W, bottom * H].map(Math.round)

test('a two-column page reads title, left, right, and the figure across both', () => {
  const { areas } = page(
    ...lines(100, 40, 380, 60),
    ...lines(40, 80, 232, 350),
    ...lines(248, 80, 440, 350),
    [60, 380, 420, 480],
    [236, 610, 244, 616]
  )
  assert.deepEqual(Array.from(areas, px), [
    [100, 40, 380, 55],
    [40, 80, 232, 347],
    [248, 80, 440, 347],
    [60, 380, 420, 616]
  ])
})

test('one column, a table and a few lines side by side stay whole', () => {
  assert.equal(page(...lines(40, 40, 440, 600)).areas.length, 1)
  const cells = [40, 130, 220, 310, 390].flatMap((x) => lines(x, 40, x + 50, 300))
  assert.equal(page(...cells).areas.length, 1)
  const brief = page(
    ...lines(40, 40, 200, 80),
    ...lines(260, 40, 440, 80),
    ...lines(40, 100, 440, 600)
  )
  assert.equal(brief.areas.length, 1)
})

test('numbers before the items of a list belong to their column', () => {
  const { areas } = page(
    ...lines(40, 40, 50, 600),
    ...lines(58, 40, 232, 600),
    ...lines(250, 40, 260, 600),
    ...lines(268, 40, 440, 600)
  )
  assert.deepEqual(
    Array.from(areas, (area) => px(area)[0]),
    [40, 250]
  )
})

test('a line of turned text in the margin is no part of the first column', () => {
  const { areas } = page(
    [12, 150, 24, 480],
    ...lines(40, 40, 232, 600),
    ...lines(250, 40, 440, 600)
  )
  assert.deepEqual(
    Array.from(areas, (area) => px(area)[0]),
    [40, 250]
  )
})

test('header and footer lines are passed over, and an empty page has nothing', () => {
  const { areas } = page([40, 20, 440, 26], ...lines(40, 60, 232, 500), ...lines(250, 60, 440, 500))
  assert.equal(areas.length, 2)
  assert.deepEqual([...page().areas], [])
  assert.equal(nearestArea([], 0.5, 0.5), undefined)
})

test('a figure narrower than its column is found; text, a short line and a wide figure are not', () => {
  const { areas, blockAt } = page(
    ...lines(40, 40, 440, 200),
    [140, 220, 340, 320],
    [200, 340, 280, 346],
    ...lines(40, 370, 440, 600)
  )
  assert.equal(areas.length, 1)
  assert.deepEqual(px(blockAt(areas[0], 260 / H)), [140, 220, 340, 320])
  assert.equal(blockAt(areas[0], 100 / H), null)
  assert.equal(blockAt(areas[0], 343 / H), null)
  assert.equal(blockAt(areas[0], 0), null)
})

test('the nearest area is the one around the point, or beside it', () => {
  const left = { left: 0.1, top: 0.1, right: 0.45, bottom: 0.9 }
  const right = { left: 0.55, top: 0.1, right: 0.9, bottom: 0.9 }
  assert.equal(nearestArea([left, right], 0.2, 0.5), left)
  assert.equal(nearestArea([left, right], 0.99, 0.5), right)
})

const view = { width: 1032, height: 800 }
const column = { left: 0.1, top: 0.1, right: 0.5, bottom: 0.9 }

test('a column fills the width, a figure is all in view, and neither gets too large', () => {
  const sheet = { width: 500, height: 700 }
  assert.equal(fitRatio(sheet, column, view, false, 1e6), 5)
  assert.ok(Math.abs(fitRatio(sheet, column, view, true, 1e6) - 768 / 560) < 1e-9)
  assert.equal(fitRatio(sheet, column, view, false, 1500), 3)
  // The next column is as good as this wide: no redraw.
  assert.equal(fitRatio({ width: 2480, height: 3500 }, column, view, false, 1e6), 1)
})

test('the line under the mouse stays, but no paper shows beyond the column', () => {
  const at = { left: 0, top: 0, width: 2500, height: 3500 }
  const go = (y, from, box = column) => scrollToArea(at, box, view, false, { y, at: from })
  assert.deepEqual({ ...go(0.5, 300) }, { left: 750 - 516, top: 1450 })
  assert.equal(go(0.11, 700).top, 350 - AREA_PAD)
  assert.equal(go(0.89, 10).top, 3150 + AREA_PAD - 800)
  const short = { ...column, bottom: 0.2 }
  assert.equal(go(0.2, 0, short).top, 350 - AREA_PAD)
  assert.equal(scrollToArea(at, short, view, true, { y: 0, at: 0 }).top, 525 - 400)
})

test('from between two steps, zooming goes to the next one', () => {
  const to = (zoom, action) => DOCUMENT_ZOOM_STEPS[nextZoomIndex(zoom, action)]
  assert.equal(to(2.2, 'in'), 2.5)
  assert.equal(to(2.2, 'out'), 2)
  assert.equal(to(6, 'out'), 3)
  assert.equal(to(1, 'in'), 1.1)
  assert.equal(to(1, 'out'), 0.8)
  assert.equal(to(3, 'in'), 3)
  assert.equal(to(0.5, 'out'), 0.5)
})

test('drawn pages are laid out at the new zoom with the same line on top', () => {
  const canvas = { style: { width: '600px', height: '800px' } }
  const scroller = { scrollTop: 100 }
  scalePages({ querySelectorAll: () => [canvas] }, scroller, 1.5)
  assert.deepEqual(canvas.style, { width: '900px', height: '1200px' })
  assert.equal(scroller.scrollTop, 150)
})

test('scrollbars that come or go are no resize', () => {
  const area = { offsetWidth: 800, offsetHeight: 600, clientHeight: 600 }
  const resized = resizeWatch(area)
  area.clientHeight = 590
  assert.equal(resized(), false)
  area.offsetWidth = 700
  assert.equal(resized(), true)
  assert.equal(resized(), false)
})
