import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import type { DocumentSearchController } from '../search/search-controller'
import { useSearchOptions } from '../search/search-options'
import {
  createHtmlSearchEngine,
  type HtmlSearchEngine,
  type HtmlSearchSnapshot
} from './html-search-engine'

const EMPTY: HtmlSearchSnapshot = {
  query: '',
  total: 0,
  activeIndex: 0,
  pending: false,
  failed: false
}

export function useHtmlSearch(
  viewRef: RefObject<Electron.WebviewTag>,
  url: string,
  suspended: boolean
): DocumentSearchController {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  // Chromium's search in a page has no whole-word option.
  const { matchCase } = useSearchOptions()
  const [focusRequest, setFocusRequest] = useState(0)
  const [engine, setEngine] = useState<HtmlSearchEngine | null>(null)
  const [snapshot, setSnapshot] = useState(EMPTY)

  useEffect(() => {
    const view = viewRef.current
    setIsOpen(false)
    setQuery('')
    setSnapshot(EMPTY)
    if (!view) return
    const current = createHtmlSearchEngine(view, setSnapshot)
    setEngine(current)
    return () => current.dispose()
  }, [viewRef, url])

  const openSearch = useCallback(() => {
    if (suspended) return
    setIsOpen(true)
    setFocusRequest((request) => request + 1)
  }, [suspended])
  const closeSearch = useCallback(() => {
    setIsOpen(false)
    viewRef.current?.focus()
  }, [viewRef])
  const updateQuery = useCallback((value: string) => setQuery(value), [])
  const move = useCallback((direction: 1 | -1) => engine?.move(direction), [engine])

  useEffect(() => {
    if (isOpen && !suspended) engine?.search(query, matchCase)
    else engine?.close()
  }, [engine, isOpen, matchCase, query, suspended])

  useEffect(() => {
    if (!isOpen || suspended) return
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      closeSearch()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [isOpen, suspended, closeSearch])

  return useMemo(
    () => ({
      isOpen,
      query,
      focusRequest,
      total: query.trim() ? snapshot.total : 0,
      activeIndex: snapshot.activeIndex,
      pending:
        Boolean(query.trim()) &&
        !snapshot.failed &&
        (!engine || snapshot.pending || query !== snapshot.query),
      failed: snapshot.failed,
      openSearch,
      closeSearch,
      updateQuery,
      move
    }),
    [isOpen, query, focusRequest, snapshot, engine, openSearch, closeSearch, updateQuery, move]
  )
}
