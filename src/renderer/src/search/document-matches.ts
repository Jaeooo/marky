import { matchContext } from './document-text-index'
import { snippetAt, type MatchGroup, type SearchMatches } from './match-list'

/** The found ranges of one article, grouped by the heading above them. */
export function documentMatches(query: string, ranges: Range[]): SearchMatches {
  const groups: MatchGroup[] = []
  let current: object | null | undefined
  ranges.forEach((range, first) => {
    const heading = matchContext(range)?.segment.heading ?? null
    if (heading !== current) {
      current = heading
      groups.push({ heading: heading?.title, first, count: 0 })
    }
    groups[groups.length - 1].count++
  })
  return {
    query,
    groups,
    snippet: (index) => {
      const context = matchContext(ranges[index])
      return context
        ? snippetAt(context.segment.text, context.start, context.end)
        : { before: '', match: '', after: '' }
    }
  }
}
