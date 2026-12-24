import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  byPlace,
  HIGHLIGHT_CONTEXT,
  locateHighlight,
  type Highlight as SavedHighlight,
  type NewHighlight
} from '../../../shared/highlight'
import type { HighlightMenuState } from '../../../shared/context-menu'
import { markLanding } from '../landing/landing'
import { placeOfRange } from '../landing/places'
import { buildTextIndex, offsetIn, rangeAt } from './text-index'

const NAME = 'muni-highlight'

interface Options {
  /** The element that holds the document; the highlights live in its text. */
  containerRef: RefObject<HTMLElement>
  articleRef: RefObject<HTMLElement>
  /** Highlights belong to this file; null for any document that cannot have them. */
  path: string | null
  /** A PDF: its text is one layer for each page on screen. */
  pdf: boolean
  /** Brings a PDF page on screen. */
  goToPage: (page: number) => void
}

/** Text a highlight can be in: the article, or one page of a PDF. */
interface Root {
  element: Element
  page?: number
}

export function useHighlights({ containerRef, articleRef, path, pdf, goToPage }: Options): {
  list: SavedHighlight[]
  menuState: (x: number, y: number) => HighlightMenuState
  jumpTo: (id: string) => void
} {
  const [list, setList] = useState<SavedHighlight[]>([])
  const located = useRef<{ id: string; root: Element; start: number; end: number; range: Range }[]>(
    []
  )
  const clickedRef = useRef<string | null>(null)
  // Chosen in the list while its page was not on screen.
  const jumpRef = useRef<string | null>(null)

  useEffect(() => {
    setList([])
    jumpRef.current = null
    if (!path) return
    let current = true
    const show = (saved: SavedHighlight[]): void => setList([...saved].sort(byPlace))
    void window.marky.listHighlights(path).then((saved) => current && show(saved))
    const off = window.marky.onHighlightsUpdated((update) => {
      if (update.path === path) show(update.list)
    })
    return () => {
      current = false
      off()
    }
  }, [path])

  const roots = useCallback((): Root[] => {
    if (!pdf) return articleRef.current ? [{ element: articleRef.current }] : []
    const pages = containerRef.current?.querySelectorAll<HTMLElement>('[data-pdf-page]') ?? []
    return [...pages].flatMap((page) => {
      const element = page.querySelector('.pdf-text-layer')
      return element ? [{ element, page: Number(page.dataset.pdfPage) }] : []
    })
  }, [articleRef, containerRef, pdf])

  /** Scrolls to a highlight that is in the document as drawn now. */
  const reveal = useCallback((id: string): boolean => {
    const range = located.current.find((item) => item.id === id)?.range
    const element = range?.startContainer.parentElement
    const scroller =
      element?.closest<HTMLElement>('[data-scroller]') ?? element?.closest('article')?.parentElement
    if (!range || !scroller) return false
    const at = range.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    // A long one shows from its start.
    const height = Math.min(at.height, view.height / 2)
    scroller.scrollTo({ top: scroller.scrollTop + at.top - view.top - (view.height - height) / 2 })
    markLanding(scroller, () => placeOfRange(range))
    return true
  }, [])

  const paint = useCallback(() => {
    located.current = []
    if (!('highlights' in CSS)) return
    for (const { element, page } of list.length ? roots() : []) {
      const here = list.filter((highlight) => highlight.page === page)
      if (!here.length) continue
      const index = buildTextIndex(element, pdf)
      for (const highlight of here) {
        const start = locateHighlight(index.content, highlight)
        if (start < 0) continue
        const end = start + highlight.text.length
        const range = rangeAt(index, start, end)
        if (range) located.current.push({ id: highlight.id, root: element, start, end, range })
      }
    }
    const ranges = located.current.map((item) => item.range)
    if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges))
    else CSS.highlights.delete(NAME)
    if (jumpRef.current && reveal(jumpRef.current)) jumpRef.current = null
  }, [list, pdf, reveal, roots])

  // Paint now and whenever the document changes under us: it loads late, and diagrams and
  // code highlighting rewrite it after the first render. PDF pages come and go.
  useEffect(() => {
    const container = containerRef.current
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (): void => {
      clearTimeout(timer)
      timer = setTimeout(paint, pdf ? 16 : 120)
    }
    paint()
    const observer = new MutationObserver((records) => {
      // A drag moves its sheet (pdf/steady-selection.ts) at every step, and a jump puts its
      // mark over the text (landing/landing.ts); the text stays.
      const isSheet = (node: Node): boolean =>
        node instanceof Element && node.matches('.pdf-selection-sheet, .landing-mark')
      const isDrag = ({ type, addedNodes, removedNodes }: MutationRecord): boolean =>
        type === 'childList' && [...addedNodes, ...removedNodes].every(isSheet)
      if (!records.every(isDrag)) schedule()
    })
    if (container && path)
      observer.observe(container, { childList: true, subtree: true, characterData: true })
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      CSS.highlights?.delete(NAME)
    }
  }, [containerRef, paint, path, pdf])

  /** The selection as highlights: one, or one for each PDF page it reaches over. */
  const selected = useCallback((): NewHighlight[] => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return []
    const range = selection.getRangeAt(0)
    if (!containerRef.current?.contains(range.commonAncestorContainer)) return []
    return roots().flatMap(({ element, page }) => {
      if (!range.intersectsNode(element)) return []
      const { startContainer, startOffset, endContainer, endOffset } = range
      const startsHere = element.contains(startContainer)
      const endsHere = element.contains(endContainer)
      // Only a PDF's selection goes on into the next page.
      if (!pdf && !(startsHere && endsHere)) return []
      const index = buildTextIndex(element, pdf)
      const { content } = index
      let start = startsHere ? offsetIn(index, startContainer, startOffset) : 0
      let end = endsHere ? offsetIn(index, endContainer, endOffset) : content.length
      if (start < 0 || end <= start) return []
      // A line end has no text of its own to begin or end a mark at.
      const text = content.slice(start, end)
      start += text.length - text.trimStart().length
      end -= text.length - text.trimEnd().length
      if (end <= start) return []
      return [
        {
          text: content.slice(start, end),
          prefix: content.slice(Math.max(0, start - HIGHLIGHT_CONTEXT), start),
          suffix: content.slice(end, end + HIGHLIGHT_CONTEXT),
          page,
          start
        }
      ]
    })
  }, [containerRef, pdf, roots])

  useEffect(
    () =>
      window.marky.onHighlightRequest((action) => {
        if (!path) return
        if (action === 'add') {
          const fields = selected()
          for (const field of fields) void window.marky.addHighlight(field)
          // The selection's own color would cover the new mark.
          if (fields.length) window.getSelection()?.removeAllRanges()
        } else if (clickedRef.current) void window.marky.removeHighlight(clickedRef.current)
      }),
    [path, selected]
  )

  const menuState = useCallback(
    (x: number, y: number): HighlightMenuState => {
      clickedRef.current = null
      if (!path) return { canAdd: false, canRemove: false }
      const caret = document.caretRangeFromPoint?.(x, y)
      const root = located.current.find(
        (item) => caret && item.root.contains(caret.startContainer)
      )?.root
      if (caret && root) {
        const at = offsetIn(buildTextIndex(root, pdf), caret.startContainer, caret.startOffset)
        clickedRef.current =
          located.current.find((item) => item.root === root && at >= item.start && at < item.end)
            ?.id ?? null
      }
      return { canAdd: selected().length > 0, canRemove: clickedRef.current !== null }
    },
    [path, pdf, selected]
  )

  const jumpTo = useCallback(
    (id: string) => {
      jumpRef.current = null
      if (reveal(id)) return
      const page = list.find((highlight) => highlight.id === id)?.page
      if (!page) return
      jumpRef.current = id
      goToPage(page)
    },
    [goToPage, list, reveal]
  )

  return { list, menuState, jumpTo }
}
