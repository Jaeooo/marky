export interface TextMatch {
  start: number
  end: number
}

/** Literal, case-insensitive search. Regex offsets preserve the original UTF-16 positions. */
export function findTextMatches(text: string, query: string): TextMatch[] {
  if (!query.trim()) return []
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  return Array.from(text.matchAll(pattern), (match) => ({
    start: match.index!,
    end: match.index! + match[0].length
  }))
}

export function nextMatchIndex(current: number, count: number, direction: 1 | -1): number {
  return count > 0 ? (current + direction + count) % count : 0
}
