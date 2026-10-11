import type { RecentEntry } from '../../../shared/recent-files'

function normalized(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/\\/g, '/')
}

/** All query words must occur in the name or path; pins stay above recent files. */
export function findRecentFiles(entries: RecentEntry[], query: string): RecentEntry[] {
  const terms = normalized(query).trim().split(/\s+/).filter(Boolean)
  return entries
    .filter((entry) => {
      const text = normalized(`${entry.name} ${entry.path}`)
      return terms.every((term) => text.includes(term))
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.openedAt - a.openedAt)
}
