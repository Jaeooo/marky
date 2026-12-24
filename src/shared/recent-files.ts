export interface RecentEntry {
  path: string
  name: string
  openedAt: number
  pinned: boolean
  /** Where the reader was last: a page of `end` pages, or a scroll of `end` at most. */
  place?: { at: number; end: number }
}
