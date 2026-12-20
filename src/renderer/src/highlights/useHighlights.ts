import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  HIGHLIGHT_CONTEXT,
  locateHighlight,
  type Highlight,
  type NewHighlight
} from '../../../shared/highlight'
import type { HighlightMenuState } from '../../../shared/context-menu'
import { buildTextIndex, offsetIn, rangeAt, type TextIndex } from './text-index'

const NAME = 'muni-highlight'

interface Options {
  /** The element that holds the document; the highlights live in its text. */
  containerRef: RefObject<HTMLElement>
  articleRef: RefObject<HTMLElement>
  /** Highlights belong to this file; null for any document that cannot have them. */
  path: string | null
}

export function useHighlights({ containerRef, articleRef, path }: Options): {
  menuState: (x: number, y: number) => HighlightMenuState
} {
  const [list, setList] = useState<Highlight[]>([])
  const located = useRef<{ id: string; start: number; end: number }[]>([])
  const clickedRef = useRef<string | null>(null)

  useEffect(() => {
    setList([])
    if (!path) return
    let current = true
    void window.marky.listHighlights(path).then((saved) => current && setList(saved))
    const off = window.marky.onHighlightsUpdated((update) => {
      if (update.path === path) setList(update.list)
    })
    return () => {
      current = false
      off()
    }
  }, [path])

  const paint = useCallback(() => {
    const article = articleRef.current
    located.current = []
    if (!article || !('highlights' in CSS) || !list.length) {
      CSS.highlights?.delete(NAME)
      return
    }
    const index = buildTextIndex(article)
    const ranges: Range[] = []
    for (const highlight of list) {
      const start = locateHighlight(index.content, highlight)
      if (start < 0) continue
      const end = start + highlight.text.length
      const range = rangeAt(index, start, end)
      if (!range) continue
      ranges.push(range)
      located.current.push({ id: highlight.id, start, end })
    }
    if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges))
    else CSS.highlights.delete(NAME)
  }, [articleRef, list])

  // Paint now and whenever the document changes under us: it loads late, and diagrams and
  // code highlighting rewrite it after the first render.
  useEffect(() => {
    const container = containerRef.current
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (): void => {
      clearTimeout(timer)
      timer = setTimeout(paint, 120)
    }
    paint()
    const observer = new MutationObserver(schedule)
    if (container)
      observer.observe(container, { childList: true, subtree: true, characterData: true })
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      CSS.highlights?.delete(NAME)
    }
  }, [containerRef, paint])

  // `built`: an index the caller already has, so a right-click walks the document once.
  const selectionFields = useCallback((built?: TextIndex): NewHighlight | null => {
    const article = articleRef.current
    const selection = window.getSelection()
    if (!article || !selection || selection.isCollapsed || !selection.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (!article.contains(range.commonAncestorContainer)) return null
    const index = built ?? buildTextIndex(article)
    const start = offsetIn(index, range.startContainer, range.startOffset)
    const end = offsetIn(index, range.endContainer, range.endOffset)
    if (start < 0 || end <= start) return null
    const text = index.content.slice(start, end)
    if (!text.trim()) return null
    return {
      text,
      prefix: index.content.slice(Math.max(0, start - HIGHLIGHT_CONTEXT), start),
      suffix: index.content.slice(end, end + HIGHLIGHT_CONTEXT)
    }
  }, [articleRef])

  useEffect(
    () =>
      window.marky.onHighlightRequest((action) => {
        if (action === 'add') {
          const fields = selectionFields()
          if (fields) void window.marky.addHighlight(fields)
        } else if (clickedRef.current) void window.marky.removeHighlight(clickedRef.current)
      }),
    [selectionFields]
  )

  const menuState = useCallback(
    (x: number, y: number): HighlightMenuState => {
      const article = articleRef.current
      clickedRef.current = null
      if (!path || !article) return { canAdd: false, canRemove: false }
      const index = buildTextIndex(article)
      const caret = document.caretRangeFromPoint?.(x, y)
      if (caret && article.contains(caret.startContainer)) {
        const at = offsetIn(index, caret.startContainer, caret.startOffset)
        clickedRef.current =
          located.current.find((item) => at >= item.start && at < item.end)?.id ?? null
      }
      return { canAdd: selectionFields(index) !== null, canRemove: clickedRef.current !== null }
    },
    [articleRef, path, selectionFields]
  )

  return { menuState }
}
