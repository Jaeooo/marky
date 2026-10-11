import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { nextMatchIndex } from './find-matches'
import { DocumentTextIndex } from './document-text-index'
import type { DocumentSearchController } from './search-controller'

const ALL_HIGHLIGHTS = 'marky-search-match'
const ACTIVE_HIGHLIGHT = 'marky-search-active'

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

  useEffect(() => {
    setSearchKey(null)
    setQuery('')
    setActiveIndex(0)
  }, [documentKey])

  const openSearch = useCallback(() => {
    if (!documentKey || suspended) return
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
    setQuery(value)
    setActiveIndex(0)
  }, [])

  const move = useCallback(
    (direction: 1 | -1) => {
      setActiveIndex((index) => nextMatchIndex(index, ranges.length, direction))
    },
    [ranges.length]
  )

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
    const matches = indexRef.current?.find(query) ?? []
    setRanges((previous) => (matches.length || previous.length ? matches : previous))
    setActiveIndex((index) => Math.min(index, Math.max(0, matches.length - 1)))
  }, [articleRef, documentKey, isOpen, query, revision, suspended])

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
  }, [activeIndex, isOpen, ranges, scrollRef, suspended])

  return {
    isOpen,
    query,
    activeIndex,
    total: ranges.length,
    focusRequest,
    openSearch,
    closeSearch,
    updateQuery,
    move
  }
}
