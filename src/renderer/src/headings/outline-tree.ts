import type { Heading } from '../components/Sidebar'

export interface OutlineEntry {
  /** The titles down to this entry: still the same one after the document changed around it. */
  key: string
  /** Levels below the top one. */
  depth: number
  /** Index of the entry this one is under, or -1. */
  parent: number
  hasChildren: boolean
  searchText: string
}

export interface OutlineRow {
  index: number
  /** Shown only because an entry under it matches the filter. */
  context: boolean
}

// NFKD splits Hangul syllables, so a half-typed last one ("설저") already finds "설정".
const searchable = (text: string): string => text.normalize('NFKD').toLowerCase()

export function buildOutline(headings: Heading[]): OutlineEntry[] {
  const top = headings.reduce((min, { level }) => Math.min(min, level), Infinity)
  const entries: OutlineEntry[] = []
  const open: number[] = []
  const seen = new Map<string, number>()
  headings.forEach(({ text, level }, index) => {
    while (open.length > 0 && headings[open[open.length - 1]].level >= level) open.pop()
    const parent = open[open.length - 1] ?? -1
    open.push(index)
    if (parent >= 0) entries[parent].hasChildren = true
    const path = `${parent >= 0 ? entries[parent].key : ''}\n${text}`
    const repeat = seen.get(path) ?? 0
    seen.set(path, repeat + 1)
    entries.push({
      key: repeat ? `${path}\t${repeat}` : path,
      depth: level - top,
      parent,
      hasChildren: false,
      searchText: searchable(text)
    })
  })
  return entries
}

/** What "fold all" folds: a lone title over the whole document stays open. */
export function foldableKeys(entries: OutlineEntry[]): Set<string> {
  const lone = entries.filter((entry) => entry.parent < 0).length === 1
  return new Set(
    entries
      .filter((entry) => entry.hasChildren && !(lone && entry.parent < 0))
      .map((entry) => entry.key)
  )
}

/** The entries that are not inside a folded one. */
export function unfoldedRows(entries: OutlineEntry[], folded: ReadonlySet<string>): OutlineRow[] {
  const closed: boolean[] = []
  const rows: OutlineRow[] = []
  entries.forEach(({ key, parent }, index) => {
    const hidden = parent >= 0 && closed[parent]
    closed.push(hidden || folded.has(key))
    if (!hidden) rows.push({ index, context: false })
  })
  return rows
}

/** The entries that hold every word of the query, and the ones they are under. */
export function matchingRows(entries: OutlineEntry[], query: string): OutlineRow[] {
  const words = searchable(query).split(/\s+/).filter(Boolean)
  const matches = entries.map(({ searchText }) => words.every((word) => searchText.includes(word)))
  const shown = [...matches]
  for (let index = entries.length - 1; index >= 0; index--) {
    if (shown[index] && entries[index].parent >= 0) shown[entries[index].parent] = true
  }
  return entries.flatMap((_, index) => (shown[index] ? [{ index, context: !matches[index] }] : []))
}

/** The entry itself, or the outermost folded one that hides it. */
export function visibleEntry(
  entries: OutlineEntry[],
  folded: ReadonlySet<string>,
  index: number
): number {
  let visible = index
  for (let up = entries[index]?.parent ?? -1; up >= 0; up = entries[up].parent) {
    if (folded.has(entries[up].key)) visible = up
  }
  return visible
}
