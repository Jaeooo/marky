import { DOCUMENT_ZOOM_STEPS } from './zoom'

export interface ReadingPosition {
  zoom: number
  scrollTop: number
  scrollLeft: number
  page?: number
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
    (saved.page !== undefined && (!Number.isSafeInteger(saved.page) || saved.page < 1))
  )
    return null
  return {
    zoom: saved.zoom!,
    scrollTop: Math.min(saved.scrollTop, 1e9),
    scrollLeft: Math.min(saved.scrollLeft, 1e9),
    ...(saved.page === undefined ? {} : { page: saved.page })
  }
}

export function restoredPage(page: number | undefined, numPages: number): number {
  return Math.min(Math.max(1, numPages), Math.max(1, page ?? 1))
}
