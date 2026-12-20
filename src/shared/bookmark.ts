import { normalizeReadingPosition, type ReadingPosition } from './reading-position'

export interface Bookmark {
  id: string
  path: string
  /** Section or page the reader marked; empty when there was nothing to name. */
  label: string
  position: ReadingPosition
  createdAt: number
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
    createdAt: saved.createdAt
  }
}
