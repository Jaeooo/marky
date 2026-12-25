import type { Highlight as SavedHighlight } from '../../shared/highlight'
import type { Heading, SidebarTab } from './components/Sidebar'

/** The headings of a document just opened, until its outline has been read. */
export const UNREAD_HEADINGS: Heading[] = []

/** The tabs that have something to show; Bookmarks is always there. */
export function sidebarTabs(
  folder: string | null,
  headings: Heading[],
  highlights: SavedHighlight[],
  pdf: boolean,
  comments: boolean
): SidebarTab[] {
  return [
    ...(folder !== null ? (['files'] as const) : []),
    ...(headings.length > 0 ? (['outline'] as const) : []),
    ...(pdf ? (['pages'] as const) : []),
    ...(highlights.length > 0 ? (['highlights'] as const) : []),
    'bookmarks',
    // Last: they are found some time after the PDF opens, and no other tab may move then.
    ...(comments ? (['comments'] as const) : [])
  ]
}

export interface SidebarView {
  tabs: SidebarTab[]
  /** The open tab; null while it is not known which one that will be. */
  current: SidebarTab | null
}

/**
 * The chosen tab, or the first one while that has nothing to show. A guessed outline comes
 * late, so it is not the first one: the open panel would change under the reader.
 *
 * Until the outline is read the view stays as it was for the document before (`last`), and
 * for a first document only the files show: another tab would give way to the outline at once.
 */
export function sidebarView(
  tabs: SidebarTab[],
  chosen: SidebarTab,
  headings: Heading[],
  last: SidebarView | null
): SidebarView {
  if (headings === UNREAD_HEADINGS) {
    const kept = last?.tabs ?? tabs.filter((tab) => tab === 'files')
    return { tabs: kept, current: kept.includes(chosen) ? chosen : (last?.current ?? null) }
  }
  const first = tabs.find((tab) => tab !== 'outline' || !headings[0].guessed) ?? tabs[0]
  return { tabs, current: tabs.includes(chosen) ? chosen : first }
}
