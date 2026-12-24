import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { snippetAt, type MatchSnippet } from '../search/match-list'

/** A page's text as PDF.js searched it, kept so that a snippet does not read the page again. */
export interface PdfPageText {
  text: string
  /** Offsets where a line ends. PDF.js's match offsets do not count these. */
  lineEnds: number[]
}

export function pdfPageText(content: TextContent): PdfPageText {
  const parts: string[] = []
  const lineEnds: number[] = []
  let length = 0
  for (const item of content.items) {
    if (!('str' in item)) continue
    parts.push(item.str)
    length += item.str.length
    if (item.hasEOL) lineEnds.push(length)
  }
  return { text: parts.join(''), lineEnds }
}

const REACH = 200

/** The words around a match; lines that the page breaks are joined with a space. */
export function pdfSnippet(
  { text, lineEnds }: PdfPageText,
  start: number,
  length: number
): MatchSnippet {
  const from = Math.max(0, start - REACH)
  const to = start + length + REACH
  let near = ''
  let at = from
  let matchStart = 0
  let matchEnd = 0
  const copy = (end: number): void => {
    if (start >= at && start <= end) matchStart = near.length + start - at
    if (start + length > at && start + length <= end) matchEnd = near.length + start + length - at
    near += text.slice(at, end)
    at = end
  }
  for (const end of lineEnds) {
    if (end <= from) continue
    if (end >= to) break
    copy(end)
    near += ' '
  }
  copy(Math.min(to, text.length))
  return snippetAt(near, matchStart, matchEnd)
}
