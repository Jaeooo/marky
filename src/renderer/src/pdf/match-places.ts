import type { PDFPageProxy } from 'pdfjs-dist'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { pageViewport, type PageBox } from './viewport'

/** Where a page's pieces of text are, by the offsets that PDF.js's search counts in. */
export interface PageText {
  page: PDFPageProxy
  starts: number[]
  /** The middle of each piece's first letter, in the PDF's own units: x, y, x, y… */
  points: number[]
}

export function pageText(page: PDFPageProxy, { items }: TextContent): PageText {
  const starts: number[] = []
  const points: number[] = []
  let offset = 0
  for (const item of items) {
    if (!('str' in item)) continue
    if (item.str) {
      // The transform's third and fourth numbers point up the letters, as long as the font is high.
      const [, , upX, upY, x, y] = item.transform as number[]
      starts.push(offset)
      points.push(x + upX / 3, y + upY / 3)
    }
    offset += item.str.length
  }
  return { page, starts, points }
}

/** How far down the page each match is, from 0 to 1; `box` is the part of the page that shows. */
export function matchPlaces(text: PageText, matches: number[], box?: PageBox): number[] {
  const viewport = pageViewport(text.page, 1, box)
  let piece = 0
  return matches.map((start) => {
    while (piece + 1 < text.starts.length && text.starts[piece + 1] <= start) piece++
    const [, y] = viewport.convertToViewportPoint(
      text.points[piece * 2] ?? 0,
      text.points[piece * 2 + 1] ?? 0
    )
    return Math.max(0, Math.min(1, y / viewport.height))
  })
}
