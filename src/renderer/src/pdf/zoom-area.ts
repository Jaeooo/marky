import type { Box } from './page-region'

/** Paper kept in view around what is fitted to the window, in px. */
export const AREA_PAD = 16
/** Pages are not drawn larger than this many px for a point of the PDF: 10 pt type is 50 px high. */
export const MAX_SCALE = 5
/** Less for text to read: 10 pt type is 25 px high. In a wide window the column has room beside it. */
export const MAX_TEXT_SCALE = 2.5
/** A new area this close to the zoom at hand keeps it: the next column then needs no redraw. */
const SAME = 0.02

export interface Size {
  width: number
  height: number
}

/**
 * How much larger the page must be for the box (in parts of the page) to fill the view's
 * width, or with `whole` to be all in view; exactly 1 when it does already.
 */
export function fitRatio(
  page: Size,
  box: Box,
  view: Size,
  whole: boolean,
  maxWidth: number
): number {
  const toWidth = (view.width - 2 * AREA_PAD) / ((box.right - box.left) * page.width)
  const toHeight = (view.height - 2 * AREA_PAD) / ((box.bottom - box.top) * page.height)
  const ratio = Math.min(whole ? Math.min(toWidth, toHeight) : toWidth, maxWidth / page.width)
  return Math.abs(ratio - 1) < SAME ? 1 : ratio
}

/** A height on the page, and how far below the view's top it belongs, in px. */
export interface Anchor {
  y: number
  at: number
}

/**
 * How far to scroll, given where the page is from the view's corner: the box in the middle
 * across, the anchor at its place, and no more than the padding above the box or, if it is
 * long enough, below it.
 */
export function scrollToArea(
  page: Size & { left: number; top: number },
  box: Box,
  view: Size,
  whole: boolean,
  anchor: Anchor
): { left: number; top: number } {
  const left = page.left + ((box.left + box.right) / 2) * page.width - view.width / 2
  const top = page.top + box.top * page.height
  const bottom = page.top + box.bottom * page.height
  if (whole) return { left, top: (top + bottom - view.height) / 2 }
  const wanted = page.top + anchor.y * page.height - anchor.at
  return { left, top: Math.max(top - AREA_PAD, Math.min(bottom + AREA_PAD - view.height, wanted)) }
}
