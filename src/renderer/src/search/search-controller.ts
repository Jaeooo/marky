import type { SearchMatches } from './match-list'

/** Shared by the floating search panel and each document's search implementation. */
export interface DocumentSearchController {
  isOpen: boolean
  query: string
  activeIndex: number
  total: number
  focusRequest: number
  pending?: boolean
  failed?: boolean
  openSearch: () => void
  closeSearch: () => void
  updateQuery: (query: string) => void
  move: (direction: 1 | -1) => void
  /** Every match of the last finished search. Missing where only Chromium knows them (HTML). */
  listMatches?: () => SearchMatches | null
  goTo?: (index: number) => void
}
