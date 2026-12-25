// Runs for one opened page. The app's own code does this, not the page's: every name of the
// browser in here, `document` or `getSelection`, stands for the page's (vite.tauri.config.ts).
import '../renderer/src/html/page-script'
import type { PageCalls, PageHeading, PageState } from '../shared/page'
import { firstLines, type CoverLine } from '../shared/cover'
import { DocumentTextIndex } from '../renderer/src/search/document-text-index'
import type { MatchOptions } from '../renderer/src/search/find-matches'

export interface PageSide {
  calls: PageCalls
  follow: (hash: string) => void
  headings: PageHeading[]
  state: () => PageState
  cover: () => CoverLine[]
  /** Marks every match, the one at `active` in another colour, and brings that on screen. */
  find: (query: string, options: MatchOptions) => number
  showMatch: (active: number, scroll: boolean) => void
}

const STYLE = `@media screen {
  ::highlight(muni-highlight-yellow) { background-color: rgb(250 204 21 / 40%) }
  ::highlight(muni-highlight-green) { background-color: rgb(74 222 128 / 40%) }
  ::highlight(muni-highlight-blue) { background-color: rgb(96 165 250 / 40%) }
  ::highlight(muni-highlight-pink) { background-color: rgb(244 114 182 / 40%) }
  ::highlight(muni-match) { background-color: rgb(255 255 0); color: #000 }
  ::highlight(muni-match-active) { background-color: rgb(255 150 50); color: #000 }
}`
const style = new CSSStyleSheet()
style.replaceSync(STYLE)
document.adoptedStyleSheets.push(style)

let index: DocumentTextIndex | undefined
let ranges: Range[] = []

const { muniPage } = globalThis as unknown as { muniPage: PageSide }
muniPage.cover = () => firstLines(document as unknown as Parameters<typeof firstLines>[0])
muniPage.find = (query, options) => {
  index ??= new DocumentTextIndex(document.body ?? document.documentElement)
  ranges = index.find(query, options)
  const all = new Highlight()
  for (const range of ranges) all.add(range)
  CSS.highlights.set('muni-match', all)
  return ranges.length
}
muniPage.showMatch = (active, scroll) => {
  CSS.highlights.delete('muni-match-active')
  const range = ranges[active]
  if (!range) return
  const mark = new Highlight(range)
  mark.priority = 1
  CSS.highlights.set('muni-match-active', mark)
  if (!scroll) return
  for (let up = range.startContainer.parentElement; up; up = up.parentElement)
    if (up instanceof HTMLDetailsElement) up.open = true
  const seen = range.getBoundingClientRect()
  if (seen.top >= 0 && seen.bottom <= innerHeight && seen.left >= 0 && seen.right <= innerWidth)
    return
  range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
  // The match itself, where its paragraph is higher than the window.
  const at = range.getBoundingClientRect()
  if (at.top < 0 || at.bottom > innerHeight) scrollBy(0, at.top - innerHeight / 2)
}
