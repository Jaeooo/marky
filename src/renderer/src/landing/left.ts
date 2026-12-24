import type { ReadingPosition } from '../../../shared/reading-position'

const LIMIT = 100
const left: { path: string; position: ReadingPosition; link: unknown }[] = []

/** The reader follows a link out of this place; `link` is how its document finds it again. */
export function leaveBy(path: string, position: ReadingPosition, link: unknown): void {
  left.push({ path, position, link })
  if (left.length > LIMIT) left.shift()
}

/** The link last followed from a place that back or forward returns to. */
export function linkLeftBy<T>(path: string, { zoom, page, scrollTop }: ReadingPosition): T | null {
  const place = left.findLast(
    (from) =>
      from.path === path &&
      from.position.zoom === zoom &&
      from.position.page === page &&
      Math.abs(from.position.scrollTop - scrollTop) < 2
  )
  return place ? (place.link as T) : null
}
