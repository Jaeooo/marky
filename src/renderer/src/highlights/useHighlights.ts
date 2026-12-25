import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  byPlace,
  colorOf,
  isHighlightColor,
  type Highlight as SavedHighlight,
  type HighlightColor,
  type NewHighlight
} from '../../../shared/highlight'
import type { HighlightMenuState } from '../../../shared/context-menu'
import type { PageReady } from '../../../shared/page'
import { markLanding } from '../landing/landing'
import { placeOfRange } from '../landing/places'
import {
  clearMarks,
  highlightAt,
  highlightOver,
  paintMarks,
  placeHighlights,
  type PlacedRange
} from './marks'
import { buildTextIndex, offsetIn } from './text-index'
import { openFolds } from '../folding/fold-view'
import './highlights.css'

const COLOR_KEY = 'highlightColor'
const isMac = navigator.platform.toLowerCase().includes('mac')

/** The color of the next highlight: the one chosen last, in any window. */
function lastColor(): HighlightColor {
  const saved = localStorage.getItem(COLOR_KEY)
  return isHighlightColor(saved) ? saved : 'yellow'
}

interface Options {
  /** The element that holds the document; the highlights live in its text. */
  containerRef: RefObject<HTMLElement>
  articleRef: RefObject<HTMLElement>
  /** Highlights belong to this file; null for any document that cannot have them. */
  path: string | null
  /** A PDF: its text is one layer for each page on screen. */
  pdf: boolean
  /** An HTML page, Office file or e-book: a script inside it finds and paints. */
  page: boolean
  /** That page, once it has loaded, and again after each load. */
  pageReady: PageReady | null
  /** Brings a PDF page on screen. */
  goToPage: (page: number) => void
}

/** Text a highlight can be in: the article, or one page of a PDF. */
interface Root {
  element: Element
  page?: number
}

export function useHighlights({
  containerRef,
  articleRef,
  path,
  pdf,
  page: isPage,
  pageReady,
  goToPage
}: Options): {
  list: SavedHighlight[]
  menuState: (x: number, y: number) => HighlightMenuState
  pageMenuState: (x: number, y: number, selection: string) => Promise<HighlightMenuState>
  jumpTo: (id: string) => void
} {
  const [list, setList] = useState<SavedHighlight[]>([])
  // For each text, what lies on top comes first.
  const located = useRef<(PlacedRange & { root: Element })[]>([])
  const clickedRef = useRef<string | null>(null)
  // What a color chosen in the menu changes; null: it makes a new highlight.
  const recolorRef = useRef<string | null>(null)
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
    const range = located.current.find(({ highlight }) => highlight.id === id)?.range
    const element = range?.startContainer.parentElement
    const scroller =
      element?.closest<HTMLElement>('[data-scroller]') ?? element?.closest('article')?.parentElement
    if (!range || !scroller) return false
    openFolds(range.startContainer)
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
    const texts: Parameters<typeof paintMarks>[0] = []
    for (const { element, page } of list.length ? roots() : []) {
      const here = list.filter((highlight) => highlight.page === page)
      if (!here.length) continue
      const index = buildTextIndex(element, pdf)
      const placed = placeHighlights(index, here)
      located.current.push(...placed.map((item) => ({ ...item, root: element })))
      texts.push({ index, placed })
    }
    paintMarks(texts)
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
      clearMarks()
    }
  }, [containerRef, paint, path, pdf])

  useEffect(() => {
    if (isPage && pageReady) void window.marky.callPage('paint', list)
  }, [isPage, pageReady, list])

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
      const field = highlightOver(
        index,
        startsHere ? offsetIn(index, startContainer, startOffset) : 0,
        endsHere ? offsetIn(index, endContainer, endOffset) : index.content.length
      )
      return field ? [{ ...field, page }] : []
    })
  }, [containerRef, pdf, roots])

  useEffect(
    () =>
      window.marky.onHighlightRequest((action, chosen) => {
        if (!path) return
        if (action === 'remove') {
          if (clickedRef.current) void window.marky.removeHighlight(clickedRef.current)
          return
        }
        if (chosen) localStorage.setItem(COLOR_KEY, chosen)
        const color = lastColor()
        if (action === 'color' && recolorRef.current) {
          void window.marky.setHighlightColor(recolorRef.current, color)
          return
        }
        // The same words again get the new color, not a second highlight.
        const mark = (field: NewHighlight, same?: string): void => {
          if (same) void window.marky.setHighlightColor(same, color)
          else void window.marky.addHighlight({ ...field, color })
        }
        if (isPage) {
          void window.marky.callPage('selected', null).then((found) => {
            if (!found) return
            mark(found.field, found.same)
            void window.marky.callPage('unselect', null)
          })
          return
        }
        const fields = selected()
        for (const field of fields) {
          const same = located.current.find(
            ({ highlight, start }) =>
              highlight.page === field.page &&
              start === field.start &&
              highlight.text === field.text
          )?.highlight
          mark(field, same?.id)
        }
        // The selection's own color would cover the new mark.
        if (fields.length) window.getSelection()?.removeAllRanges()
      }),
    [isPage, path, selected]
  )

  const menuFor = useCallback(
    (canAdd: boolean, selection: string, clicked?: SavedHighlight): HighlightMenuState => {
      clickedRef.current = clicked?.id ?? null
      // macOS selects the word that is right-clicked: that alone does not ask for a new one.
      const wordOnly = isMac && !/\s/.test(selection)
      const recolor = !canAdd || wordOnly ? clicked : undefined
      recolorRef.current = recolor?.id ?? null
      return {
        canAdd,
        canRemove: Boolean(clicked),
        color: recolor ? colorOf(recolor) : lastColor()
      }
    },
    []
  )

  const menuState = useCallback(
    (x: number, y: number): HighlightMenuState => {
      if (!path) return menuFor(false, '')
      const caret = document.caretRangeFromPoint?.(x, y)
      const root = located.current.find(
        (item) => caret && item.root.contains(caret.startContainer)
      )?.root
      const clicked =
        caret && root
          ? highlightAt(
              buildTextIndex(root, pdf),
              located.current.filter((item) => item.root === root),
              caret.startContainer,
              caret.startOffset
            )
          : undefined
      return menuFor(selected().length > 0, String(window.getSelection()), clicked?.highlight)
    },
    [menuFor, path, pdf, selected]
  )

  /** The same for a page, at a point in its own pixels. */
  const pageMenuState = useCallback(
    async (x: number, y: number, selection: string): Promise<HighlightMenuState> => {
      const found = await window.marky.callPage('menu', { x, y })
      return menuFor(Boolean(found?.canAdd), selection, found?.clicked ?? undefined)
    },
    [menuFor]
  )

  const jumpTo = useCallback(
    (id: string) => {
      jumpRef.current = null
      if (isPage) return void window.marky.callPage('reveal', id)
      if (reveal(id)) return
      const page = list.find((highlight) => highlight.id === id)?.page
      if (!page) return
      jumpRef.current = id
      goToPage(page)
    },
    [goToPage, isPage, list, reveal]
  )

  return { list, menuState, pageMenuState, jumpTo }
}
