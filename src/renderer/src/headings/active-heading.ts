export interface HeadingPosition {
  id: string
  top: number
}

export interface ReadingViewport {
  top: number
  height: number
  scrollTop: number
  scrollHeight: number
}

/** Follow the last heading to cross the reading line, including short final sections. */
export function findActiveHeading(
  headings: HeadingPosition[],
  viewport: ReadingViewport
): string | null {
  if (!headings.length || viewport.height <= 0) return null

  // A final heading may never reach the top when there is little content below it.
  if (viewport.scrollTop > 0 && viewport.scrollTop + viewport.height >= viewport.scrollHeight - 2) {
    return headings[headings.length - 1].id
  }

  const readingLine = viewport.top + 24
  let active = headings[0].id
  for (const heading of headings) {
    if (heading.top > readingLine) break
    active = heading.id
  }
  return active
}
