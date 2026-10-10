import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { findTextMatches, nextMatchIndex } from './find-matches'
import type { DocumentSearchController } from './search-controller'

const ALL_HIGHLIGHTS = 'marky-search-match'
const ACTIVE_HIGHLIGHT = 'marky-search-active'
const SKIPPED_ELEMENTS =
  'script, style, noscript, template, input, textarea, select, title, desc, .katex-mathml, [data-document-ui]'

interface TextPart {
  node: Text
  start: number
  end: number
}

/** Keep inline formatting searchable together, while separating paragraphs and table cells. */
function findDocumentMatches(article: HTMLElement, query: string): Range[] {
  const ranges: Range[] = []
  let parts: TextPart[] = []
  let text = ''

  const flush = (): void => {
    let startPart = 0
    let endPart = 0
    for (const match of findTextMatches(text, query)) {
      while (parts[startPart].end <= match.start) startPart++
      while (parts[endPart].end < match.end) endPart++
      const range = article.ownerDocument.createRange()
      range.setStart(parts[startPart].node, match.start - parts[startPart].start)
      range.setEnd(parts[endPart].node, match.end - parts[endPart].start)
      ranges.push(range)
    }
    parts = []
    text = ''
  }

  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? ''
      if (value) {
        parts.push({ node: node as Text, start: text.length, end: text.length + value.length })
        text += value
      }
      return
    }
    if (!(node instanceof Element)) return
    const style = getComputedStyle(node)
    if (
      node.matches(SKIPPED_ELEMENTS) ||
      node.hasAttribute('hidden') ||
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      flush()
      return
    }
    const boundary = node.tagName === 'BR' || !['inline', 'contents'].includes(style.display)
    if (boundary) flush()
    node.childNodes.forEach(visit)
    if (boundary) flush()
  }

  article.childNodes.forEach(visit)
  flush()
  return ranges
}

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
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<Range[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [focusRequest, setFocusRequest] = useState(0)

  useEffect(() => {
    setIsOpen(false)
    setQuery('')
    setActiveIndex(0)
  }, [documentKey])

  const openSearch = useCallback(() => {
    if (!documentKey || suspended) return
    setIsOpen(true)
    setFocusRequest((request) => request + 1)
  }, [documentKey, suspended])

  const closeSearch = useCallback(() => {
    setIsOpen(false)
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
    if (!isOpen || suspended || !article || !query.trim()) {
      setRanges([])
      return
    }
    const rebuild = (): void => {
      const matches = findDocumentMatches(article, query)
      setRanges(matches)
      setActiveIndex((index) => Math.min(index, Math.max(0, matches.length - 1)))
    }
    rebuild()
    // Saved Markdown and asynchronously rendered diagrams can change the displayed text.
    let frame = 0
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(rebuild)
    })
    observer.observe(article, { childList: true, characterData: true, subtree: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [articleRef, documentKey, isOpen, query, suspended])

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
