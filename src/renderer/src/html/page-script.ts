import { findActiveHeading } from '../headings/active-heading'
import {
  highlightAt,
  highlightOver,
  paintMarks,
  placeHighlights,
  type PlacedRange
} from '../highlights/marks'
import { buildTextIndex, offsetIn, type TextIndex } from '../highlights/text-index'
import type { Highlight as SavedHighlight } from '../../../shared/highlight'
import type { PageCalls, PageHeading, PageState } from '../../../shared/page'

// Runs inside an opened HTML page, Office file or e-book, in a world of its own: main puts it
// there (main/html-pages.ts) while the page's own scripts stay off. Events do not reach it,
// so main asks for what it needs. The page never changes by itself, and is read once.

let index: TextIndex | undefined
const textIndex = (): TextIndex =>
  (index ??= buildTextIndex(document.body ?? document.documentElement))
let placed: PlacedRange[] = []

interface OutlineItem {
  text: string
  level: number
  element: Element
}

/** A place in an e-book. Chapters were files of their own, so the same id can be in several. */
function bookPlace(chapter: number | string, fragment: string): Element | null {
  const section = document.getElementById(`muni-chapter-${chapter}`)
  return (fragment && section?.querySelector(`[id="${CSS.escape(fragment)}"]`)) || section
}

/** The contents of an e-book, which main/convert.ts wrote into the page. */
function bookOutline(): OutlineItem[] {
  const saved = document.querySelector<HTMLMetaElement>('head > meta[name="muni-outline"]')
  let entries: [text: string, level: number, chapter: number, fragment: string][]
  try {
    entries = JSON.parse(saved?.content ?? '[]')
  } catch {
    return []
  }
  const items: OutlineItem[] = []
  // From the end: an entry that leads nowhere, such as the name of a part, goes with the next one.
  let next: Element | null = null
  for (const [text, level, chapter, fragment] of entries.reverse()) {
    const place: Element | null = bookPlace(chapter, fragment) || next
    if (!place) continue
    next = place
    items.push({ text, level, element: place })
  }
  return items.reverse()
}

function headingOutline(): OutlineItem[] {
  return [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].flatMap((element) => {
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text || !element.getClientRects().length) return []
    return [{ text, level: Number(element.tagName[1]), element }]
  })
}

const book = bookOutline()
const outline = book.length ? book : headingOutline()
const idOf = (at: number): string => `page-heading-${at}`

function openDetails(node: Node): void {
  for (let up = node.parentElement; up; up = up.parentElement)
    if (up instanceof HTMLDetailsElement) up.open = true
}

function show(element: Element): void {
  openDetails(element)
  element.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function selectedRange(): Range | null {
  const selection = getSelection()
  return selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
}

const calls: PageCalls = {
  paint(list: SavedHighlight[]) {
    placed = list.length ? placeHighlights(textIndex(), list) : []
    paintMarks(placed.length ? [{ index: textIndex(), placed }] : [])
  },
  menu({ x, y }) {
    const caret = document.caretRangeFromPoint(x, y)
    const clicked = caret && highlightAt(textIndex(), placed, caret, x)
    return { canAdd: calls.selected(null) !== null, clicked: clicked?.highlight ?? null }
  },
  selected() {
    const range = selectedRange()
    if (!range) return null
    const field = highlightOver(
      textIndex(),
      offsetIn(textIndex(), range.startContainer, range.startOffset),
      offsetIn(textIndex(), range.endContainer, range.endOffset)
    )
    if (!field) return null
    const same = placed.find(
      ({ start, highlight }) => start === field.start && highlight.text === field.text
    )
    return { field, same: same?.highlight.id }
  },
  unselect() {
    getSelection()?.removeAllRanges()
  },
  reveal(id) {
    const range = placed.find(({ highlight }) => highlight.id === id)?.range
    if (!range) return
    openDetails(range.startContainer)
    // Brings on screen what scrolls by itself inside the page, then the page.
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    const at = range.getBoundingClientRect()
    // A long one shows from its start.
    scrollBy(0, at.top - (innerHeight - Math.min(at.height, innerHeight / 2)) / 2)
  },
  goTo(id) {
    const element = outline.find((_, at) => idOf(at) === id)?.element
    if (element) show(element)
  }
}

const page = {
  calls,
  /** Goes where a link in the page leads; main/convert.ts wrote those between chapters. */
  follow(hash: string): void {
    const [, chapter, fragment] = /^#muni-chapter-(\d+):(.*)$/.exec(hash) ?? []
    const place = chapter
      ? bookPlace(chapter, decodeURIComponent(fragment))
      : document.getElementById(decodeURIComponent(hash.slice(1)))
    if (place) show(place)
  },
  headings: outline.map(({ text, level }, at): PageHeading => ({ id: idOf(at), text, level })),
  state(): PageState {
    const {
      scrollTop = 0,
      scrollLeft = 0,
      scrollHeight = 0,
      clientHeight = 0
    } = document.scrollingElement ?? {}
    return {
      scrollTop,
      scrollLeft,
      end: scrollHeight - clientHeight,
      heading: findActiveHeading(
        outline.map(({ element }, at) => ({
          id: idOf(at),
          top: element.getBoundingClientRect().top
        })),
        { top: 0, height: clientHeight, scrollTop, scrollHeight }
      )
    }
  }
}

Object.assign(globalThis, { muniPage: page })
