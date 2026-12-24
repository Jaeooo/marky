import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'
import type { PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import { pageName } from '../../../shared/page-labels'
import type { DocumentSearchController } from '../search/search-controller'
import { useSearchOptions } from '../search/search-options'
import { useScrollMarks } from '../search/useScrollMarks'
import type { PdfSearchEngine, PdfSearchSnapshot } from './pdf-search-engine'
import { pdfSearchRanges } from './pdf-search-ranges'
import type { PageBox } from './viewport'

const ALL_HIGHLIGHTS = 'marky-pdf-search-match'
const ACTIVE_HIGHLIGHT = 'marky-pdf-search-active'
const EMPTY: PdfSearchSnapshot = {
  query: '',
  total: 0,
  activeIndex: 0,
  pending: false,
  revision: 0,
  navigation: 0,
  matches: null
}

export interface RenderedPdfPage {
  page: number
  zoom: number
  layer: TextLayer
}

/** Where a page lies in the scrolled content, in pixels, and the part of it that shows. */
export type PagePlace = (page: number) => { top: number; height: number; box?: PageBox }

interface Options {
  doc: PDFDocumentProxy | null
  /** The PDF's own names for its pages, if it has any. */
  labels: string[] | null
  data: Uint8Array
  page: number
  /** Every page whose text layer is on screen. */
  rendered: RenderedPdfPage[]
  suspended: boolean
  loadFailed: boolean
  /** Continuous scrolling only: page by page the scroll bar is not the document's. */
  placeOf?: PagePlace
  navigate: (page: number) => void
  pageRef: RefObject<HTMLElement>
  scrollRef: RefObject<HTMLDivElement>
}

export function usePdfSearch({
  doc,
  labels,
  data,
  page,
  rendered,
  suspended,
  loadFailed,
  placeOf,
  navigate,
  pageRef,
  scrollRef
}: Options): DocumentSearchController {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const options = useSearchOptions()
  const [focusRequest, setFocusRequest] = useState(0)
  const [engine, setEngine] = useState<PdfSearchEngine | null>(null)
  const [snapshot, setSnapshot] = useState(EMPTY)
  const [failed, setFailed] = useState(false)
  const pageNumberRef = useRef(page)
  const navigateRef = useRef(navigate)
  pageNumberRef.current = page
  navigateRef.current = navigate
  const scrolledRef = useRef<{ layer: TextLayer; navigation: number; selected: number } | null>(
    null
  )

  useEffect(() => {
    setIsOpen(false)
    setQuery('')
  }, [data])

  useEffect(() => {
    let cancelled = false
    let current: PdfSearchEngine | undefined
    setEngine(null)
    setSnapshot(EMPTY)
    setFailed(false)
    if (doc) {
      void import('./pdf-search-engine')
        .then(({ createPdfSearchEngine }) => {
          if (cancelled) return
          current = createPdfSearchEngine(doc, {
            getPage: () => pageNumberRef.current,
            navigate: (next) => navigateRef.current(next),
            onUpdate: (next) => {
              if (!cancelled) setSnapshot(next)
            }
          })
          setEngine(current)
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
    }
    return () => {
      cancelled = true
      current?.dispose()
    }
  }, [doc])

  const openSearch = useCallback(() => {
    if (suspended) return
    setIsOpen(true)
    setFocusRequest((request) => request + 1)
  }, [suspended])
  const closeSearch = useCallback(() => {
    setIsOpen(false)
    pageRef.current?.focus({ preventScroll: true })
  }, [pageRef])
  const updateQuery = useCallback((value: string) => setQuery(value), [])
  const move = useCallback((direction: 1 | -1) => engine?.move(direction), [engine])
  const goTo = useCallback((index: number) => engine?.goTo(index), [engine])
  const { matches } = snapshot
  const named = useMemo(
    () =>
      matches &&
      labels && {
        ...matches,
        groups: matches.groups.map((group) => ({
          ...group,
          pageLabel: group.page ? pageName(labels, group.page) : undefined
        }))
      },
    [matches, labels]
  )
  const listMatches = useCallback(() => named ?? matches, [named, matches])

  useEffect(() => {
    if (!engine) return
    if (isOpen && !suspended) engine.search(query, options)
    else engine.close()
  }, [engine, isOpen, options, query, suspended])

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

  useLayoutEffect(() => {
    CSS.highlights.delete(ALL_HIGHLIGHTS)
    CSS.highlights.delete(ACTIVE_HIGHLIGHT)
    if (
      !isOpen ||
      suspended ||
      !rendered.length ||
      !engine ||
      !query.trim() ||
      query !== snapshot.query
    ) {
      scrolledRef.current = null
      return
    }
    const highlight = new Highlight()
    let active: { range: Range; layer: TextLayer; selected: number } | undefined
    for (const page of rendered) {
      const matches = engine.matches(page.page)
      const ranges = pdfSearchRanges(page.layer, matches.starts, matches.lengths, document)
      ranges.forEach(({ range }) => highlight.add(range))
      const hit = ranges.find(({ index }) => index === matches.selected)
      if (hit) active = { range: hit.range, layer: page.layer, selected: matches.selected }
    }
    CSS.highlights.set(ALL_HIGHLIGHTS, highlight)
    const scroller = scrollRef.current
    if (active && scroller) {
      const selected = new Highlight(active.range)
      selected.priority = 1
      CSS.highlights.set(ACTIVE_HIGHLIGHT, selected)
      const last = scrolledRef.current
      if (
        last?.layer !== active.layer ||
        last.navigation !== snapshot.navigation ||
        last.selected !== active.selected
      ) {
        const rect = active.range.getBoundingClientRect()
        const viewport = scroller.getBoundingClientRect()
        scroller.scrollTo({
          top: scroller.scrollTop + rect.top - viewport.top - viewport.height / 2 + rect.height / 2,
          left:
            scroller.scrollLeft + rect.left - viewport.left - viewport.width / 2 + rect.width / 2
        })
        scrolledRef.current = {
          layer: active.layer,
          navigation: snapshot.navigation,
          selected: active.selected
        }
      }
    }
    return () => {
      CSS.highlights.delete(ALL_HIGHLIGHTS)
      CSS.highlights.delete(ACTIVE_HIGHLIGHT)
    }
  }, [engine, isOpen, query, rendered, scrollRef, snapshot, suspended])

  const tops = useMemo(() => {
    if (!doc || !engine || !placeOf || !isOpen || suspended) return null
    if (!snapshot.total || query !== snapshot.query) return null
    const tops: number[] = []
    for (let page = 1; page <= doc.numPages; page++) {
      const { top, height, box } = placeOf(page)
      for (const place of engine.places(page, box)) tops.push(top + place * height)
    }
    return tops
  }, [doc, engine, isOpen, placeOf, query, snapshot, suspended])
  useScrollMarks(scrollRef, snapshot.total, snapshot.activeIndex, tops)

  return useMemo(
    () => ({
      isOpen,
      query,
      focusRequest,
      total: query.trim() ? snapshot.total : 0,
      activeIndex: snapshot.activeIndex,
      pending:
        Boolean(query.trim()) &&
        !failed &&
        !loadFailed &&
        (!engine || snapshot.pending || query !== snapshot.query),
      failed: failed || loadFailed,
      openSearch,
      closeSearch,
      updateQuery,
      move,
      listMatches,
      goTo
    }),
    [
      isOpen,
      query,
      focusRequest,
      snapshot.total,
      snapshot.activeIndex,
      snapshot.pending,
      snapshot.query,
      failed,
      loadFailed,
      engine,
      openSearch,
      closeSearch,
      updateQuery,
      move,
      listMatches,
      goTo
    ]
  )
}
