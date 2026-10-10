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
}
