import { colorOf, type Highlight } from '../../../shared/highlight'

/** A highlight found in the text, over [start, end) of it. */
export interface Placed {
  highlight: Highlight
  start: number
  end: number
}

/** What lies on top comes first: the shorter mark, so that none hides whole under another. */
export const byLayer = (a: Placed, b: Placed): number =>
  a.end - a.start - (b.end - b.start) || b.highlight.createdAt - a.highlight.createdAt

/**
 * The parts of `placed[at]` that show, given all marks of one text in layer order. Colors are
 * see-through: two on the same words would mix into a third one, so the lower one is cut.
 */
export function visibleParts(placed: Placed[], at: number): [start: number, end: number][] {
  const { highlight, start, end } = placed[at]
  let parts: [number, number][] = [[start, end]]
  for (const above of placed.slice(0, at)) {
    if (above.end <= start || above.start >= end) continue
    if (colorOf(above.highlight) === colorOf(highlight)) continue
    parts = parts.flatMap(([from, to]) =>
      [
        [from, Math.min(to, above.start)] as [number, number],
        [Math.max(from, above.end), to] as [number, number]
      ].filter(([a, b]) => a < b)
    )
  }
  return parts
}
