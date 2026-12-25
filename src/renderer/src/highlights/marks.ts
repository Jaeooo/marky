import {
  colorOf,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_CONTEXT,
  locateHighlight,
  type Highlight as SavedHighlight,
  type HighlightColor,
  type NewHighlight
} from '../../../shared/highlight'
import { byLayer, visibleParts, type Placed } from './layers'
import { offsetIn, rangeAt, type TextIndex } from './text-index'

// Finds, paints and makes highlights in one text. The app uses it for its own documents, and
// html/page-script.ts inside the HTML pages, Office files and e-books.

export type PlacedRange = Placed & { range: Range }

const registryName = (color: HighlightColor): string => `muni-highlight-${color}`

export function clearMarks(): void {
  for (const color of HIGHLIGHT_COLORS) CSS.highlights?.delete(registryName(color))
}

/** Where the highlights are in the text; what lies on top comes first. */
export function placeHighlights(index: TextIndex, list: SavedHighlight[]): PlacedRange[] {
  return list
    .flatMap((highlight) => {
      const start = locateHighlight(index.content, highlight)
      if (start < 0) return []
      const end = start + highlight.text.length
      const range = rangeAt(index, start, end)
      return range ? [{ highlight, start, end, range }] : []
    })
    .sort(byLayer)
}

/** Paints these texts' highlights in place of all that were painted before. */
export function paintMarks(texts: { index: TextIndex; placed: PlacedRange[] }[]): void {
  const ranges = new Map<HighlightColor, Range[]>()
  for (const { index, placed } of texts)
    placed.forEach(({ highlight }, at) => {
      const color = colorOf(highlight)
      if (!ranges.has(color)) ranges.set(color, [])
      for (const [from, to] of visibleParts(placed, at)) {
        const range = rangeAt(index, from, to)
        if (range) ranges.get(color)!.push(range)
      }
    })
  clearMarks()
  for (const [color, parts] of ranges) {
    const marks = new Highlight(...parts)
    // Under the marks of a search, whichever was painted first.
    marks.priority = -1
    CSS.highlights.set(registryName(color), marks)
  }
}

/** A highlight over [start, end) of the text, without the white space at its ends. */
export function highlightOver(
  { content }: TextIndex,
  start: number,
  end: number
): NewHighlight | null {
  if (start < 0 || end <= start) return null
  // A line end has no text of its own to begin or end a mark at.
  const text = content.slice(start, end)
  start += text.length - text.trimStart().length
  end -= text.length - text.trimEnd().length
  if (end <= start) return null
  return {
    text: content.slice(start, end),
    prefix: content.slice(Math.max(0, start - HIGHLIGHT_CONTEXT), start),
    suffix: content.slice(end, end + HIGHLIGHT_CONTEXT),
    start
  }
}

/** The highlight on top at a point: `caret` is what caretRangeFromPoint gives for it. */
export function highlightAt<T extends Placed>(
  index: TextIndex,
  placed: T[],
  caret: Range,
  x: number
): T | undefined {
  // On the right half of a letter the caret is behind it.
  const behind = x < caret.getBoundingClientRect().left ? 1 : 0
  const at = offsetIn(index, caret.startContainer, caret.startOffset) - behind
  return placed.find((item) => at >= item.start && at < item.end)
}
