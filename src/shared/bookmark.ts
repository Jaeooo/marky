import { normalizeReadingPosition, type ReadingPosition } from './reading-position'

export interface Bookmark {
  id: string
  path: string
  /** Section or page the reader marked; empty when there was nothing to name. */
  label: string
  position: ReadingPosition
  /** The PDF's own name for the page, if it has one. */
  pageLabel?: string
  createdAt: number
}

/**
 * Whether two reading positions are the same spot for a bookmark: the same PDF page,
 * or in text within about two lines (compared at zoom 1, so zooming keeps the match).
 */
export function sameSpot(a: ReadingPosition, b: ReadingPosition): boolean {
  if (a.page !== undefined || b.page !== undefined) return a.page === b.page
  return Math.abs(a.scrollTop / a.zoom - b.scrollTop / b.zoom) < 48
}

export function normalizeBookmark(value: unknown): Bookmark | null {
  if (!value || typeof value !== 'object') return null
  const saved = value as Partial<Bookmark>
  const position = normalizeReadingPosition(saved.position)
  if (
    typeof saved.id !== 'string' ||
    !saved.id ||
    typeof saved.path !== 'string' ||
    !saved.path ||
    !position ||
    typeof saved.createdAt !== 'number' ||
    !Number.isFinite(saved.createdAt)
  )
    return null
  return {
    id: saved.id,
    path: saved.path,
    label: typeof saved.label === 'string' ? saved.label.slice(0, 200) : '',
    position,
    ...(typeof saved.pageLabel === 'string' && saved.pageLabel
      ? { pageLabel: saved.pageLabel.slice(0, 200) }
      : {}),
    createdAt: saved.createdAt
  }
}
