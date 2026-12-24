import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { pageViewport, type PageBox } from './viewport'

/** Pages are looked at this wide, in pixels: enough to see where the ink is. */
export const LOOK_WIDTH = 240
/** Lighter than this in every color is paper. */
const PAPER = 250
/** Pages that tell the document's own margins. */
const SAMPLES = 10
/** Paper left around the ink, as a part of the page's width. */
const PADDING = 0.02

/** Whether the pixel whose colors start at `i` is not paper. */
export function hasInk(pixels: Uint8ClampedArray, i: number): boolean {
  return pixels[i] < PAPER || pixels[i + 1] < PAPER || pixels[i + 2] < PAPER
}

/** The pixels with ink: left, top, right, bottom, the last two just past it. */
export function inkBounds(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number, number] | null {
  let left = width
  let top = height
  let right = 0
  let bottom = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!hasInk(pixels, (y * width + x) * 4)) continue
      if (x < left) left = x
      if (x >= right) right = x + 1
      if (y < top) top = y
      bottom = y + 1
    }
  return right ? [left, top, right, bottom] : null
}

/** The box around all of these boxes. */
export function unite(boxes: PageBox[]): PageBox {
  return [
    Math.min(...boxes.map((box) => box[0])),
    Math.min(...boxes.map((box) => box[1])),
    Math.max(...boxes.map((box) => box[2])),
    Math.max(...boxes.map((box) => box[3]))
  ]
}

/**
 * The box most of these pages fit in: each edge without the page that goes furthest, as one
 * odd page (a stamp beside a paper's first) would give all the others its margin.
 */
export function usualBox(boxes: PageBox[]): PageBox {
  const skip = boxes.length > 3 ? 1 : 0
  const edge = (i: 0 | 1 | 2 | 3, sign: number): number =>
    boxes.map((box) => box[i]).sort((a, b) => (a - b) * sign)[skip]
  return [edge(0, 1), edge(1, 1), edge(2, -1), edge(3, -1)]
}

/** Where a page has ink, with a little paper around it; null for an empty page. */
export async function pageInk(page: PDFPageProxy): Promise<PageBox | null> {
  const viewport = pageViewport(page, LOOK_WIDTH / pageViewport(page, 1).width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  await page.render({ canvasContext: context, viewport }).promise
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  const ink = inkBounds(data, canvas.width, canvas.height)
  if (!ink) return null
  const pad = LOOK_WIDTH * PADDING
  // The PDF's own units, whichever way the page is turned.
  const [x1, y1] = viewport.convertToPdfPoint(ink[0] - pad, ink[1] - pad)
  const [x2, y2] = viewport.convertToPdfPoint(ink[2] + pad, ink[3] + pad)
  const [left, bottom, right, top] = page.view
  return [
    Math.max(left, Math.min(x1, x2)),
    Math.max(bottom, Math.min(y1, y2)),
    Math.min(right, Math.max(x1, x2)),
    Math.min(top, Math.max(y1, y2))
  ]
}

export type BoxOf = (page: number) => Promise<PageBox | undefined>

/**
 * Cuts the margins off a document's pages. A sample of pages sets one box for all, so they
 * keep one size; a page with ink outside it gets a bigger one, so nothing is ever cut off.
 */
export function cropper(doc: PDFDocumentProxy): BoxOf {
  const inks = new Map<number, Promise<PageBox | null>>()
  const inkOf = (number: number): Promise<PageBox | null> => {
    let ink = inks.get(number)
    if (!ink) inks.set(number, (ink = doc.getPage(number).then(pageInk)))
    return ink
  }
  const shape = (page: PDFPageProxy): string => `${page.view} ${page.rotate}`
  let shared: Promise<{ shape: string; box: PageBox | null }> | undefined
  const share = async (): Promise<{ shape: string; box: PageBox | null }> => {
    // From the middle: a cover is often of another kind than the pages after it.
    const middle = shape(await doc.getPage(Math.ceil(doc.numPages / 2)))
    const count = Math.min(SAMPLES, doc.numPages)
    const numbers = Array.from({ length: count }, (_, i) =>
      Math.min(doc.numPages, 1 + Math.round((i * (doc.numPages - 1)) / Math.max(1, count - 1)))
    )
    const boxes = await Promise.all(
      numbers.map(async (n) => (shape(await doc.getPage(n)) === middle ? inkOf(n) : null))
    )
    const found = boxes.filter((box) => box !== null)
    return { shape: middle, box: found.length ? usualBox(found) : null }
  }
  return async (number) => {
    const [page, ink, common] = await Promise.all([
      doc.getPage(number),
      inkOf(number),
      (shared ??= share())
    ])
    const boxes = [ink, common.shape === shape(page) ? common.box : null].filter(
      (box) => box !== null
    )
    return boxes.length ? unite(boxes) : undefined
  }
}
