import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { nextMatchIndex } from './find-matches'
import { documentMatches } from './document-matches'
import { DocumentTextIndex } from './document-text-index'
import { foldedAt, openFolds } from '../folding/fold-view'
import type { DocumentSearchController } from './search-controller'
import { useSearchOptions } from './search-options'
import { useScrollMarks } from './useScrollMarks'

const ALL_HIGHLIGHTS = 'marky-search-match'
const ACTIVE_HIGHLIGHT = 'marky-search-active'
/** Pause after a keystroke before the document is searched. */
const FIND_DELAY_MS = 120

interface Options {
  articleRef: RefObject<HTMLElement>
  scrollRef: RefObject<HTMLDivElement>
  documentKey: string | null
  suspended: boolean
}

export function useDocumentSearch({
  articleRef,
  scrollRef,
  documentKey,
  suspended
}: Options): DocumentSearchController {
  const [searchKey, setSearchKey] = useState<string | null>(null)
  const isOpen = documentKey !== null && searchKey === documentKey
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<Range[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [focusRequest, setFocusRequest] = useState(0)
  const indexRef = useRef<DocumentTextIndex | null>(null)
  const [revision, setRevision] = useState(0)
  // Scroll to the active match only when the reader moved it (typed, pressed Enter);
  // a re-index after a theme switch, resize or late render must not pull the view back.
  const [scrollRequest, setScrollRequest] = useState(0)
  const scrolledFor = useRef(0)
  /** The query `ranges` were found for; typing shows stale ranges until the search runs. */
  const foundFor = useRef('')
  const options = useSearchOptions()
  const foundWith = useRef(options)
  const activeRange = useRef<Range>()
  activeRange.current = ranges[activeIndex]

  useEffect(() => {
    setSearchKey(null)
    setQuery('')
    setActiveIndex(0)
  }, [documentKey])

  const openSearch = useCallback(() => {
    if (!documentKey || suspended) return
    setScrollRequest((request) => request + 1)
    setSearchKey(documentKey)
    setFocusRequest((request) => request + 1)
  }, [documentKey, suspended])

  const closeSearch = useCallback(() => {
    setSearchKey(null)
    articleRef.current?.focus({ preventScroll: true })
  }, [articleRef])

  useEffect(() => {
    if (!isOpen || suspended) return
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault()
        closeSearch()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isOpen, suspended, closeSearch])

  const updateQuery = useCallback((value: string) => {
    setScrollRequest((request) => request + 1)
    setQuery(value)
    setActiveIndex(0)
  }, [])

  const move = useCallback(
    (direction: 1 | -1) => {
      setScrollRequest((request) => request + 1)
      setActiveIndex((index) => nextMatchIndex(index, ranges.length, direction))
    },
    [ranges.length]
  )

  const goTo = useCallback((index: number) => {
    setScrollRequest((request) => request + 1)
    setActiveIndex(index)
  }, [])

  const listMatches = useCallback(() => documentMatches(foundFor.current, ranges), [ranges])

  useEffect(() => {
    const article = articleRef.current
    indexRef.current = isOpen && !suspended && article ? new DocumentTextIndex(article) : null
    if (!indexRef.current || !article) return
    let frame = 0
    const invalidate = (): void => {
      indexRef.current?.invalidate()
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          setRevision((value) => value + 1)
        })
      }
    }
    // Saved text, Shiki/Mermaid, author visibility rules and reading layout can change the index.
    const observer = new MutationObserver(invalidate)
    observer.observe(article, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open']
    })
    observer.observe(article.ownerDocument.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style']
    })
    const resize = new ResizeObserver(invalidate)
    resize.observe(article)
    return () => {
      observer.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      indexRef.current = null
    }
  }, [articleRef, documentKey, isOpen, suspended])

  useEffect(() => {
    const switched = foundWith.current !== options
    // Typing waits a moment, so a long document is not searched on every keystroke.
    const timer = setTimeout(
      () => {
        const matches = indexRef.current?.find(query, options) ?? []
        foundFor.current = query
        foundWith.current = options
        setRanges((previous) => (matches.length || previous.length ? matches : previous))
        // With another option the reader stays at the same match, or goes to the next one.
        const near = switched ? activeRange.current : undefined
        const next = near
          ? matches.findIndex((range) => range.compareBoundaryPoints(0, near) >= 0)
          : -1
        if (near) setScrollRequest((request) => request + 1)
        setActiveIndex((index) =>
          Math.min(next < 0 ? index : next, Math.max(0, matches.length - 1))
        )
      },
      query && !switched ? FIND_DELAY_MS : 0
    )
    return () => clearTimeout(timer)
  }, [articleRef, documentKey, isOpen, options, query, revision, suspended])

  useLayoutEffect(() => {
    CSS.highlights.delete(ALL_HIGHLIGHTS)
    if (isOpen && !suspended && ranges.length) {
      const highlight = new Highlight()
      ranges.forEach((range) => highlight.add(range))
      CSS.highlights.set(ALL_HIGHLIGHTS, highlight)
    }
    return () => {
      CSS.highlights.delete(ALL_HIGHLIGHTS)
    }
  }, [isOpen, ranges, suspended])

  useLayoutEffect(() => {
    CSS.highlights.delete(ACTIVE_HIGHLIGHT)
    const range = ranges[activeIndex]
    const scroller = scrollRef.current
    if (isOpen && !suspended && range && scroller) {
      const highlight = new Highlight(range)
      highlight.priority = 1
      CSS.highlights.set(ACTIVE_HIGHLIGHT, highlight)
    }
    if (
      isOpen &&
      !suspended &&
      range &&
      scroller &&
      scrollRequest !== scrolledFor.current &&
      foundFor.current === query
    ) {
      scrolledFor.current = scrollRequest
      openFolds(range.startContainer)
      const rect = range.getBoundingClientRect()
      const viewport = scroller.getBoundingClientRect()
      scroller.scrollTo({
        top: scroller.scrollTop + rect.top - viewport.top - viewport.height / 2 + rect.height / 2
      })
      const code = range.startContainer.parentElement?.closest('pre')
      if (code) {
        const bounds = code.getBoundingClientRect()
        if (rect.left < bounds.left || rect.right > bounds.right) {
          code.scrollLeft += rect.left - bounds.left - bounds.width / 2 + rect.width / 2
        }
      }
    }
    return () => {
      CSS.highlights.delete(ACTIVE_HIGHLIGHT)
    }
  }, [activeIndex, isOpen, query, ranges, scrollRef, scrollRequest, suspended])

  const topOf = useCallback(
    (index: number): number => {
      const scroller = scrollRef.current
      const range = ranges[index]
      if (!scroller || !range) return 0
      // A match in a folded section is marked where its heading is.
      const { top, height } = (foldedAt(range.startContainer) ?? range).getBoundingClientRect()
      return top + height / 2 - scroller.getBoundingClientRect().top + scroller.scrollTop
    },
    [ranges, scrollRef]
  )
  useScrollMarks(scrollRef, ranges.length, activeIndex, isOpen && !suspended ? topOf : null)

  return {
    isOpen,
    query,
    activeIndex,
    total: ranges.length,
    focusRequest,
    openSearch,
    closeSearch,
    updateQuery,
    move,
    listMatches,
    goTo
  }
}
