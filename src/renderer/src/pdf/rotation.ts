import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfRotation, ReadingPosition } from '../../../shared/reading-position'
import type { BoxOf } from './crop'

/** A point on a page, in parts of its width and height. */
export type PagePoint = [x: number, y: number]

const KEY = 'pdfRotations'
/** Files whose rotation is kept, the ones turned last. */
const LIMIT = 500

function saved(): [path: string, rotation: unknown][] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list)
      ? list.filter((entry) => Array.isArray(entry) && entry.length === 2)
      : []
  } catch {
    return []
  }
}

/** How far the reader has turned this file's pages. */
export function savedRotation(path: string): PdfRotation {
  const rotation = saved().find((entry) => entry[0] === path)?.[1]
  return rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0
}

export function saveRotation(path: string, rotation: PdfRotation): void {
  const others = saved().filter((entry) => entry[0] !== path)
  if (rotation) others.push([path, rotation])
  localStorage.setItem(KEY, JSON.stringify(others.slice(-LIMIT)))
}

export function addRotation(rotation: PdfRotation, by: PdfRotation): PdfRotation {
  return ((rotation + by) % 360) as PdfRotation
}

/** Where a point of a page is once the page has turned. */
export function turnPoint([x, y]: PagePoint, by: PdfRotation): PagePoint {
  if (by === 90) return [1 - y, x]
  if (by === 180) return [1 - x, 1 - y]
  if (by === 270) return [y, 1 - x]
  return [x, y]
}

/** A page's width and height once it has turned; the same again turns them back. */
export function turnSize([width, height]: [number, number], by: PdfRotation): [number, number] {
  return by % 180 ? [height, width] : [width, height]
}

/** The part of each page to show, turned as the reader has it: what pageViewport takes. */
export function rotatedBoxes(
  doc: PDFDocumentProxy,
  boxOf: BoxOf | undefined,
  rotation: PdfRotation
): BoxOf | undefined {
  if (!rotation) return boxOf
  return async (number) => {
    const [left, bottom, right, top] = (await boxOf?.(number)) ?? (await doc.getPage(number)).view
    return [left, bottom, right, top, rotation]
  }
}

/** A place kept while the pages were turned another way: only its page still means something. */
export function placeIn(rotation: PdfRotation, place: ReadingPosition): ReadingPosition {
  return (place.rotation ?? 0) === rotation ? place : { ...place, scrollTop: 0, scrollLeft: 0 }
}

/**
 * How far above a link's target the view of `height` begins. What follows the target is below
 * it on an upright page, and above it on one that is upside down or turned to the left.
 */
export function viewAbove(rotation: PdfRotation, height: number): number {
  return rotation >= 180 ? height : 0
}
