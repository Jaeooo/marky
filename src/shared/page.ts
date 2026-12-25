import type { Highlight, NewHighlight } from './highlight'

// What the app and the script inside an opened page (renderer/src/html/page-script.ts) say to
// each other. Pages are HTML files, Office files and e-books.

export interface PageHeading {
  id: string
  text: string
  level: number
}

/** The page has loaded, at the place it was left. */
export interface PageReady {
  path: string
  headings: PageHeading[]
}

export interface PageState {
  scrollTop: number
  scrollLeft: number
  /** The furthest it scrolls down. */
  end: number
  /** The heading the reader is under. */
  heading: string | null
}

/** What renderer/src/html/slides-script.ts makes of a PowerPoint file. */
export interface SlidesPage {
  /** A section for each slide. */
  html: string
  /** The pictures it shows, by the names it uses. */
  pictures: { name: string; data: Uint8Array }[]
  width: number
  height: number
  titles: string[]
}

/** What the app asks of a page. Each takes one value, which must survive JSON. */
export interface PageCalls {
  paint: (list: Highlight[]) => void
  /** What a highlight menu can do at this point, in the page's own pixels. */
  menu: (at: { x: number; y: number }) => { canAdd: boolean; clicked: Highlight | null }
  /** The selection as a highlight, and the one that is over the same words already. */
  selected: (_: null) => { field: NewHighlight; same?: string } | null
  unselect: (_: null) => void
  reveal: (id: string) => void
  goTo: (headingId: string) => void
}

export const PAGE_CALLS = [
  'paint',
  'menu',
  'selected',
  'unselect',
  'reveal',
  'goTo'
] as const satisfies (keyof PageCalls)[]

/** A right-click in a page; the point is in the window's pixels. */
export interface PageContextMenu {
  x: number
  y: number
  selectionText: string
  href: string
}
