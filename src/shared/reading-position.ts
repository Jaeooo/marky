import { DOCUMENT_ZOOM_STEPS } from './zoom'

/** Degrees clockwise that the reader has turned a PDF's pages. */
export type PdfRotation = 0 | 90 | 180 | 270

export interface ReadingPosition {
  zoom: number
  scrollTop: number
  scrollLeft: number
  page?: number
  /** How the PDF's pages were turned then; a scroll offset means something only that way. */
  rotation?: PdfRotation
  /** The document's last page, or for text the largest scrollTop; unknown when it all fits. */
  end?: number
}

export function normalizeReadingPosition(value: unknown): ReadingPosition | null {
  if (!value || typeof value !== 'object') return null
  const saved = value as Partial<ReadingPosition>
  if (
    !DOCUMENT_ZOOM_STEPS.includes(saved.zoom!) ||
    typeof saved.scrollTop !== 'number' ||
    !Number.isFinite(saved.scrollTop) ||
    saved.scrollTop < 0 ||
    typeof saved.scrollLeft !== 'number' ||
    !Number.isFinite(saved.scrollLeft) ||
    saved.scrollLeft < 0 ||
    (saved.page !== undefined && (!Number.isSafeInteger(saved.page) || saved.page < 1)) ||
    (saved.end !== undefined && !(Number.isFinite(saved.end) && saved.end > 0))
  )
    return null
  return {
    zoom: saved.zoom!,
    scrollTop: Math.min(saved.scrollTop, 1e9),
    scrollLeft: Math.min(saved.scrollLeft, 1e9),
    ...(saved.page === undefined ? {} : { page: saved.page }),
    ...([90, 180, 270].includes(saved.rotation!) ? { rotation: saved.rotation } : {}),
    ...(saved.end === undefined ? {} : { end: saved.end })
  }
}

export function restoredPage(page: number | undefined, numPages: number): number {
  return Math.min(Math.max(1, numPages), Math.max(1, page ?? 1))
}
