import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { PdfRotation } from '../../../shared/reading-position'

/**
 * Part of a page, in the PDF's own units: left, bottom, right, top. Then how far the reader has
 * turned the page clockwise, in degrees, on top of the page's own rotation.
 */
export type PageBox = [number, number, number, number, rotation?: PdfRotation]

/** The one place a page's size and coordinates come from: all of it, or the part in `box`. */
export function pageViewport(page: PDFPageProxy, scale: number, box?: PageBox): PageViewport {
  const whole = page.getViewport({ scale })
  if (!box) return whole
  // pdf.js does not export the class, and its own clone() cannot change the box.
  const Viewport = whole.constructor as new (options: object) => PageViewport
  const [left, bottom, right, top, rotation = 0] = box
  return new Viewport({
    viewBox: [left, bottom, right, top],
    userUnit: page.userUnit,
    scale,
    rotation: (whole.rotation + rotation) % 360
  })
}
