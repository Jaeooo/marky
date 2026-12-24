/** The matches that share one place: a page of a PDF, or the text below one heading. */
export interface MatchGroup {
  page?: number
  /** The PDF's own name for the page. */
  pageLabel?: string
  heading?: string
  /** Index of the first match in the document. */
  first: number
  count: number
}

export interface MatchSnippet {
  before: string
  match: string
  after: string
}

/** One finished search. Snippets are made on demand: a search may give thousands of matches. */
export interface SearchMatches {
  query: string
  groups: MatchGroup[]
  snippet: (index: number) => MatchSnippet
}

const BEFORE = 28
const AFTER = 120

/** The words around a match, on one line. Few before it, so that the match itself always shows. */
export function snippetAt(text: string, start: number, end: number): MatchSnippet {
  const from = Math.max(0, start - BEFORE)
  const line = (value: string): string => value.replace(/\s+/g, ' ')
  let before = text.slice(from, start)
  if (from > 0) {
    // Drop the half word (or half emoji) at the cut.
    const cut = /\s/.test(text[from - 1])
      ? before
      : before.replace(/^\S*\s+(?=\S)|^[\udc00-\udfff]/, '')
    before = '…' + cut.trimStart()
  }
  return {
    before: line(before.trimStart()),
    match: line(text.slice(start, end)),
    after: line(text.slice(end, end + AFTER)).trimEnd()
  }
}

/** Last position in an ascending list whose value is at most `target`; 0 when there is none. */
function lastAtMost(length: number, valueAt: (i: number) => number, target: number): number {
  let low = 0
  let high = length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (valueAt(middle) <= target) low = middle
    else high = middle - 1
  }
  return low
}

/** Position in `groups` of the group that holds a match. */
export function groupOf(groups: MatchGroup[], index: number): number {
  return lastAtMost(groups.length, (i) => groups[i].first, index)
}

export const ROW_HEIGHT = 44
export const TITLE_HEIGHT = 26

/** Height above a group's first row; without a title it is only a margin. */
export const titleHeight = (group: MatchGroup): number =>
  group.page || group.heading ? TITLE_HEIGHT : 4

/** Top of every group, and the height of the whole list at the end. */
export function groupTops(groups: MatchGroup[]): number[] {
  const tops = [0]
  for (const group of groups)
    tops.push(tops[tops.length - 1] + titleHeight(group) + group.count * ROW_HEIGHT)
  return tops
}

/** The rows between two heights of the list, by group. `from` and `to` count within the group. */
export function visibleRows(
  groups: MatchGroup[],
  tops: number[],
  top: number,
  bottom: number
): { group: number; from: number; to: number }[] {
  const visible: { group: number; from: number; to: number }[] = []
  for (
    let i = lastAtMost(groups.length, (group) => tops[group], top);
    i < groups.length && tops[i] < bottom;
    i++
  ) {
    const rows = tops[i] + titleHeight(groups[i])
    visible.push({
      group: i,
      from: Math.max(0, Math.floor((top - rows) / ROW_HEIGHT)),
      to: Math.min(groups[i].count, Math.max(0, Math.ceil((bottom - rows) / ROW_HEIGHT)))
    })
  }
  return visible
}
