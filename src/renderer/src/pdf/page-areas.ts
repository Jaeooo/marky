import type { PDFDocumentProxy } from 'pdfjs-dist'
import { hasInk, LOOK_WIDTH as CROP_LOOK_WIDTH, type BoxOf } from './crop'
import type { Box } from './page-region'
import { pageViewport } from './viewport'

/** Pages are looked at this wide, in pixels: enough to tell the gap between two columns. */
const LOOK_WIDTH = 2 * CROP_LOOK_WIDTH
/** Parts of the page's width. A gap between columns is at least this wide… */
const GUTTER = 0.0104
/** …and goes on for this long; a shorter one is only a few lines that happen to leave it. */
const GUTTER_LENGTH = 0.13
/** Without paper between it and what lies across it, as inside a figure, it must be this long. */
const TIGHT_LENGTH = 0.4
/** A column is this wide at least; what is narrower is a cell of a table, */
const COLUMN = 0.2
/** or, narrower still, the numbers beside the lines or before the items of a list. */
const LABEL = 0.08
/** Paper between a stamp in the margin and the text. */
const STAMP_GAP = 0.018
/** A figure or table on its own: this high at least, with this much paper above and below. */
const BLOCK_HEIGHT = 0.06
const BLOCK_GAP = 0.0175
/** Of its column's width: a wider block is best seen as the column. */
const BLOCK_WIDTH = 0.85
/** First or last on a page and lower than this, one line of plain text is its header or footer. */
const LINE = 0.025

/** Where a page has ink; one byte for a pixel. */
export interface Ink {
  pixels: Uint8Array
  width: number
  height: number
}

/** Sums the ink, so that any box of it is counted at once. */
function counter({ pixels, width, height }: Ink): (box: Box) => number {
  const row = width + 1
  const sums = new Uint32Array(row * (height + 1))
  for (let y = 0; y < height; y++)
    for (let x = 0, line = 0; x < width; x++) {
      line += pixels[y * width + x]
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + line
    }
  return ({ left, top, right, bottom }) =>
    sums[bottom * row + right] -
    sums[top * row + right] -
    sums[bottom * row + left] +
    sums[top * row + left]
}

/** The box without the paper around its ink. */
function trim(box: Box, count: (box: Box) => number): Box | null {
  if (!count(box)) return null
  const { left, top, right, bottom } = box
  const out = { ...box }
  while (!count({ ...box, right: out.left + 1, left })) out.left++
  while (!count({ ...box, left: out.right - 1, right })) out.right--
  while (!count({ ...box, bottom: out.top + 1, top })) out.top++
  while (!count({ ...box, top: out.bottom - 1, bottom })) out.bottom--
  return out
}

/** The columns of a box that a gap goes through from top to bottom; one if there is none. */
function columnsOf(box: Box, page: Ink, count: (box: Box) => number): Box[] {
  const gutter = Math.round(page.width * GUTTER)
  const cells: Box[] = []
  let start = -1
  let end = -1
  for (let x = box.left; x < box.right; x++) {
    if (!count({ ...box, left: x, right: x + 1 })) continue
    if (start >= 0 && x - end >= gutter) {
      cells.push({ ...box, left: start, right: end })
      start = x
    }
    if (start < 0) start = x
    end = x + 1
  }
  if (start >= 0) cells.push({ ...box, left: start, right: end })
  const wide = (cell: Box): boolean => cell.right - cell.left >= page.width * COLUMN
  const labels = cells.filter((cell) => cell.right - cell.left < page.width * LABEL).length
  const columns = cells.filter(wide).length
  if (columns < 2 || labels > columns || columns + labels < cells.length) return [box]
  // A label stays with the column nearest to it.
  const out: Box[] = []
  cells.forEach((cell, i) => {
    const last = out.at(-1)
    const joins =
      last &&
      (!wide(last) ||
        (!wide(cell) &&
          (i === cells.length - 1 || cell.left - last.right < cells[i + 1].left - cell.right)))
    if (joins) last.right = cell.right
    else out.push({ ...cell })
  })
  return out
}

/**
 * The page without a line of turned text down its side, as arXiv stamps on first pages: it is as
 * good as solid from top to bottom, unlike labels and line numbers.
 */
function withoutStamp(box: Box, page: Ink, count: (box: Box) => number): Box {
  const gap = Math.round(page.width * STAMP_GAP)
  for (let x = box.left + 1; x < box.left + page.width * LABEL; x++) {
    if (count({ ...box, left: x, right: Math.min(box.right, x + gap) })) continue
    const stamp = trim({ ...box, right: x }, count)!
    const high = stamp.bottom - stamp.top
    let blank = 0
    for (let y = stamp.top; y < stamp.bottom; y++)
      if (!count({ ...stamp, top: y, bottom: y + 1 })) blank++
    return high > page.height / 5 && blank < high * 0.3 ? { ...box, left: x } : box
  }
  return box
}

/** The longest part of a box, from side to side, that has columns. */
function columnBand(box: Box, page: Ink, count: (box: Box) => number): Box | null {
  const gutter = Math.round(page.width * GUTTER)
  const length = Math.round(page.width * GUTTER_LENGTH)
  const side = Math.round(page.width * COLUMN)
  const bands = new Map<string, Box>()
  for (let x = box.left + side; x <= box.right - side - gutter; x++) {
    let top = box.top
    for (let y = box.top; y <= box.bottom; y++) {
      if (y < box.bottom && !count({ left: x, right: x + gutter, top: y, bottom: y + 1 })) continue
      if (y - top >= length) bands.set(`${top} ${y}`, { ...box, top, bottom: y })
      top = y + 1
    }
  }
  return (
    [...bands.values()]
      .sort((a, b) => b.bottom - b.top - (a.bottom - a.top))
      .find((band) => {
        const inner = trim(band, count)
        if (!inner) return false
        const free =
          (band.top === box.top || inner.top > band.top) &&
          (band.bottom === box.bottom || inner.bottom < band.bottom)
        return (
          inner.bottom - inner.top >= (free ? length : page.width * TIGHT_LENGTH) &&
          columnsOf(inner, page, count).length > 1
        )
      }) ?? null
  )
}

function split(area: Box, page: Ink, count: (box: Box) => number, out: Box[]): void {
  const box = trim(area, count)
  if (!box) return
  const band = columnBand(box, page, count)
  if (!band) {
    out.push(box)
    return
  }
  split({ ...box, bottom: band.top }, page, count, out)
  for (const column of columnsOf(trim(band, count)!, page, count)) split(column, page, count, out)
  split({ ...box, top: band.bottom }, page, count, out)
}

export interface PageAreas {
  /** The columns and what goes across them, in reading order. All in parts of the page, 0 to 1. */
  areas: Box[]
  /** The figure or table at this height of an area, if it is narrower than the area. */
  blockAt: (area: Box, y: number) => Box | null
}

export function findAreas(page: Ink): PageAreas {
  const { width, height } = page
  const count = counter(page)
  const found: Box[] = []
  const ink = trim({ left: 0, top: 0, right: width, bottom: height }, count)
  if (ink) split(withoutStamp(ink, page, count), page, count, found)
  const isLine = (box: Box): boolean => box.bottom - box.top < width * LINE
  while (found.length > 1 && isLine(found[0])) found.shift()
  while (found.length > 1 && isLine(found.at(-1)!)) found.pop()
  const toPage = (box: Box): Box => ({
    left: box.left / width,
    top: box.top / height,
    right: box.right / width,
    bottom: box.bottom / height
  })
  return {
    areas: found.map(toPage),
    blockAt: (area, at) => {
      const box = {
        left: Math.round(area.left * width),
        top: Math.round(area.top * height),
        right: Math.round(area.right * width),
        bottom: Math.round(area.bottom * height)
      }
      const gap = Math.round(width * BLOCK_GAP)
      const blank = (y: number): boolean => !count({ ...box, top: y, bottom: y + 1 })
      const end = (step: 1 | -1): number => {
        let y = Math.min(box.bottom - 1, Math.max(box.top, Math.floor(at * height)))
        let ink = y
        for (; y >= box.top && y < box.bottom && Math.abs(y - ink) <= gap; y += step)
          if (!blank(y)) ink = y
        return ink
      }
      const block = trim({ ...box, top: end(-1), bottom: end(1) + 1 }, count)
      return block &&
        block.bottom - block.top >= width * BLOCK_HEIGHT &&
        block.right - block.left < (box.right - box.left) * BLOCK_WIDTH
        ? toPage(block)
        : null
    }
  }
}

/** The area at a place, or the one nearest to it. */
export function nearestArea(areas: Box[], x: number, y: number): Box | undefined {
  const distance = (box: Box): number =>
    Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))
  return areas.reduce<Box | undefined>(
    (best, box) => (best && distance(best) <= distance(box) ? best : box),
    undefined
  )
}

/** Looks a page over once, when it is first asked for. `boxOf`: the part of it that shows. */
export function areaFinder(
  doc: PDFDocumentProxy,
  boxOf?: BoxOf
): (page: number) => Promise<PageAreas> {
  const pages = new Map<number, Promise<PageAreas>>()
  const look = async (number: number): Promise<PageAreas> => {
    const [page, box] = await Promise.all([doc.getPage(number), boxOf?.(number)])
    const viewport = pageViewport(page, LOOK_WIDTH / pageViewport(page, 1, box).width, box)
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const canvasContext = canvas.getContext('2d', { willReadFrequently: true })!
    await page.render({ canvasContext, viewport }).promise
    const { data } = canvasContext.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = new Uint8Array(canvas.width * canvas.height)
    for (let i = 0; i < pixels.length; i++) pixels[i] = hasInk(data, i * 4) ? 1 : 0
    return findAreas({ pixels, width: canvas.width, height: canvas.height })
  }
  return (number) => {
    let page = pages.get(number)
    if (!page) pages.set(number, (page = look(number)))
    return page
  }
}
