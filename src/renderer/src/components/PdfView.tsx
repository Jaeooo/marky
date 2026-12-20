import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import { restoredPage, type ReadingPosition } from '../../../shared/reading-position'
import { useReadingScroll } from '../reading/useReadingScroll'
import { renderPdfPage } from '../pdf/render-page'
import { usePdfSearch } from '../pdf/usePdfSearch'
import type { DocumentSearchController } from '../search/search-controller'
import { ChevronLeftIcon, FitPageIcon, FitWidthIcon, IconButton, SpreadIcon } from './ui'
import './PdfView.css'

interface Props {
  data: Uint8Array
  path: string
  zoom: number
  /** Show two pages side by side, (1, 2), (3, 4)... */
  spread: boolean
  onSpreadChange: (spread: boolean) => void
  /** What 100% means: the whole page in view, or the page as wide as the window. */
  fit: 'page' | 'width'
  onFitChange: (fit: 'page' | 'width') => void
  initialPosition?: ReadingPosition
  suspended: boolean
  onSearchChange: (path: string, search: DocumentSearchController) => void
}

/** The page's p-6 breathing room on both sides. */
const PAGE_MARGIN = 48
/** Space between the two pages of a spread (gap-4). */
const PAGE_GAP = 16

export default function PdfView({
  data,
  path,
  zoom,
  spread,
  onSpreadChange,
  fit: fitMode,
  onFitChange,
  initialPosition,
  suspended,
  onSearchChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [pageNum, setPageNum] = useState(1)
  const [pagePosition, setPagePosition] = useState(initialPosition)
  // What is drawn: the first page shown, the zoom, and each page's text layer.
  const [drawn, setDrawn] = useState<{
    start: number
    zoom: number
    layers: Record<number, TextLayer>
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const canvas2Ref = useRef<HTMLCanvasElement>(null)
  const text2Ref = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  // Size of the reading area; 100% zoom fits a whole page inside it.
  const [area, setArea] = useState<{ width: number; height: number } | null>(null)
  const shownRef = useRef({ doc, pageNum, zoom })
  shownRef.current = { doc, pageNum, zoom }
  const savePosition = useCallback(
    (position: ReadingPosition) => {
      window.marky.saveReadingPosition(path, { ...position, page: pageNum })
    },
    [path, pageNum]
  )

  // In a spread the left page is the odd one; pageNum may be either (search lands on the right).
  const start = spread && pageNum % 2 === 0 ? pageNum - 1 : pageNum
  const hasRight = spread && doc !== null && start + 1 <= doc.numPages
  const isDrawn = drawn?.start === start && drawn.zoom === zoom

  useReadingScroll({
    scrollRef,
    contentRef: pageRef,
    documentKey: `${path}:${start}`,
    initialPosition: pagePosition,
    zoom,
    ready: isDrawn,
    onChange: savePosition
  })

  const navigate = useCallback(
    (page: number) => {
      if (!doc || page === pageNum) return
      setPagePosition(undefined)
      setPageNum(restoredPage(page, doc.numPages))
    },
    [doc, pageNum]
  )
  const searchRendered = useMemo(() => {
    const layer = isDrawn ? drawn?.layers[pageNum] : undefined
    return layer ? { page: pageNum, zoom, layer } : null
  }, [isDrawn, drawn, pageNum, zoom])
  const search = usePdfSearch({
    doc,
    data,
    page: pageNum,
    rendered: searchRendered,
    suspended,
    loadFailed: Boolean(error),
    navigate,
    pageRef,
    scrollRef
  })
  // The panel is controlled by App: publish before React restores input values,
  // so fast keystrokes cannot be overwritten by the previous parent's query.
  useLayoutEffect(() => onSearchChange(path, search), [onSearchChange, path, search])

  useEffect(() => {
    let cancelled = false
    let loadingTask: PDFDocumentLoadingTask | undefined
    const shown = shownRef.current
    const scroller = scrollRef.current
    // New data for a loaded document is the file changed on disk: stay where the reader is.
    const position =
      shown.doc && scroller
        ? {
            zoom: shown.zoom,
            scrollTop: scroller.scrollTop,
            scrollLeft: scroller.scrollLeft,
            page: shown.pageNum
          }
        : initialPosition
    setDoc(null)
    setError(null)
    setDrawn(null)
    setPagePosition(position)
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        const workerUrl = await import('pdfjs-dist/build/pdf.worker.mjs?url')
        if (cancelled) return
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default
        loadingTask = pdfjs.getDocument({ data: data.slice() })
        const loaded = await loadingTask.promise
        if (cancelled) return
        setPageNum(restoredPage(position?.page, loaded.numPages))
        setDoc(loaded)
      } catch (err) {
        if (!cancelled) setError(String(err))
      }
    })()
    return () => {
      cancelled = true
      void loadingTask?.destroy().catch(() => {})
    }
  }, [data, initialPosition])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = (): void =>
      setArea((a) =>
        a?.width === el.clientWidth && a.height === el.clientHeight
          ? a
          : { width: el.clientWidth, height: el.clientHeight }
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!doc || !area) return
    setDrawn(null)
    let cancelled = false
    const tasks: ReturnType<typeof renderPdfPage>[] = []
    const clearSelection = (): void => {
      const selection = window.getSelection()
      if (
        selection &&
        (pageRef.current?.contains(selection.anchorNode) ||
          pageRef.current?.contains(selection.focusNode))
      )
        selection.removeAllRanges()
    }
    clearSelection()
    textRef.current?.replaceChildren()
    text2Ref.current?.replaceChildren()
    void (async () => {
      try {
        const numbers = hasRight ? [start, start + 1] : [start]
        const pages = await Promise.all(numbers.map((n) => doc.getPage(n)))
        if (cancelled) return
        const targets: [HTMLCanvasElement | null, HTMLDivElement | null][] = [
          [canvasRef.current, textRef.current],
          [canvas2Ref.current, text2Ref.current]
        ]
        if (targets.slice(0, pages.length).some(([c, t]) => !c || !t)) return
        // The pair's own sizes set the fit, so mixed page sizes still fill the area.
        const natural = pages.map((page) => page.getViewport({ scale: 1 }))
        const width = natural.reduce((sum, v) => sum + v.width, 0)
        const height = Math.max(...natural.map((v) => v.height))
        const toWidth = (area.width - PAGE_MARGIN - (pages.length - 1) * PAGE_GAP) / width
        const fit =
          fitMode === 'width' ? toWidth : Math.min(toWidth, (area.height - PAGE_MARGIN) / height)
        const scale = zoom * Math.max(fit, 0.1)
        pages.forEach((page, index) => {
          const [canvas, text] = targets[index]
          tasks.push(renderPdfPage(page, canvas!, text!, scale))
        })
        const layers = await Promise.all(tasks.map((task) => task.promise))
        if (cancelled || layers.some((layer) => !layer)) return
        setDrawn({
          start,
          zoom,
          layers: Object.fromEntries(numbers.map((n, index) => [n, layers[index]!]))
        })
      } catch (err) {
        if (!cancelled) setError(String(err))
      }
    })()
    return () => {
      cancelled = true
      tasks.forEach((task) => task.cancel())
      clearSelection()
    }
  }, [doc, start, hasRight, zoom, area, fitMode])

  const changePage = (delta: number): void => {
    navigate(start + delta * (spread ? 2 : 1))
  }
  const lastShown = start + (hasRight ? 1 : 0)

  if (error)
    return (
      <div className="flex h-full items-center justify-center text-ui-body text-muted">
        {t('viewer.pdfFailed', { error })}
      </div>
    )

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-center gap-1.5 border-b border-line py-1 text-ui-caption text-muted">
        <IconButton
          size="sm"
          disabled={!doc || start <= 1}
          onClick={() => changePage(-1)}
          label={t('viewer.previousPage')}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span className="tabular-nums">
          {hasRight ? `${start}–${start + 1}` : start} / {doc?.numPages ?? '–'}
        </span>
        <IconButton
          size="sm"
          disabled={!doc || lastShown >= doc.numPages}
          onClick={() => changePage(1)}
          label={t('viewer.nextPage')}
        >
          <ChevronLeftIcon className="rotate-180" />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => onFitChange(fitMode === 'page' ? 'width' : 'page')}
          label={t(fitMode === 'page' ? 'viewer.fitWidth' : 'viewer.fitPage')}
          className="ml-3"
        >
          {fitMode === 'page' ? <FitWidthIcon /> : <FitPageIcon />}
        </IconButton>
        <IconButton
          size="sm"
          aria-pressed={spread}
          onClick={() => onSpreadChange(!spread)}
          label={t('viewer.twoPages')}
        >
          <SpreadIcon />
        </IconButton>
      </div>
      {/* Light theme: a gray desk, so the white paper reads as a page and not as more screen. */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto bg-ink/[0.06] dark:bg-transparent"
      >
        <div className="flex min-h-full min-w-fit justify-center p-6">
          <article
            ref={pageRef}
            className="flex h-fit shrink-0 gap-4 outline-none"
            tabIndex={-1}
            aria-label={t('viewer.pdfPage', { page: start })}
          >
            <div className="relative bg-white shadow-md">
              <canvas ref={canvasRef} className="block" aria-hidden="true" />
              <div ref={textRef} className="absolute inset-0" />
            </div>
            {hasRight && (
              <div className="relative bg-white shadow-md">
                <canvas ref={canvas2Ref} className="block" aria-hidden="true" />
                <div ref={text2Ref} className="absolute inset-0" />
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  )
}
