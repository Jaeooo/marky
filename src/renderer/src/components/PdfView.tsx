import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import { restoredPage, type ReadingPosition } from '../../../shared/reading-position'
import { useReadingScroll } from '../reading/useReadingScroll'
import { renderPdfPage } from '../pdf/render-page'
import { usePdfSearch, type RenderedPdfPage } from '../pdf/usePdfSearch'
import type { DocumentSearchController } from '../search/search-controller'
import { ChevronLeftIcon, IconButton } from './ui'
import './PdfView.css'

interface Props {
  data: Uint8Array
  path: string
  zoom: number
  initialPosition?: ReadingPosition
  suspended: boolean
  onSearchChange: (path: string, search: DocumentSearchController) => void
}

/** The page's p-6 breathing room on both sides. */
const PAGE_MARGIN = 48

export default function PdfView({
  data,
  path,
  zoom,
  initialPosition,
  suspended,
  onSearchChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [pageNum, setPageNum] = useState(1)
  const [pagePosition, setPagePosition] = useState(initialPosition)
  const [rendered, setRendered] = useState<RenderedPdfPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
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

  useReadingScroll({
    scrollRef,
    contentRef: pageRef,
    documentKey: `${path}:${pageNum}`,
    initialPosition: pagePosition,
    zoom,
    ready: rendered?.page === pageNum && rendered.zoom === zoom,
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
  const search = usePdfSearch({
    doc,
    data,
    page: pageNum,
    rendered: rendered?.page === pageNum && rendered.zoom === zoom ? rendered : null,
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
    setRendered(null)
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
    setRendered(null)
    let cancelled = false
    let task: ReturnType<typeof renderPdfPage> | undefined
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
    void (async () => {
      try {
        const page = await doc.getPage(pageNum)
        if (cancelled) return
        const canvas = canvasRef.current
        const textContainer = textRef.current
        if (!canvas || !textContainer) return
        // The page's own size sets the fit, so mixed page sizes each fill the area.
        const natural = page.getViewport({ scale: 1 })
        const fit = Math.min(
          (area.width - PAGE_MARGIN) / natural.width,
          (area.height - PAGE_MARGIN) / natural.height
        )
        task = renderPdfPage(page, canvas, textContainer, zoom * Math.max(fit, 0.1))
        const layer = await task.promise
        if (!cancelled && layer) setRendered({ page: pageNum, zoom, layer })
      } catch (err) {
        if (!cancelled) setError(String(err))
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
      clearSelection()
    }
  }, [doc, pageNum, zoom, area])

  const changePage = (delta: number): void => {
    navigate(pageNum + delta)
  }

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
          disabled={!doc || pageNum <= 1}
          onClick={() => changePage(-1)}
          label={t('viewer.previousPage')}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span className="tabular-nums">
          {pageNum} / {doc?.numPages ?? '–'}
        </span>
        <IconButton
          size="sm"
          disabled={!doc || pageNum >= doc.numPages}
          onClick={() => changePage(1)}
          label={t('viewer.nextPage')}
        >
          <ChevronLeftIcon className="rotate-180" />
        </IconButton>
      </div>
      {/* Light theme: a gray desk, so the white paper reads as a page and not as more screen. */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-ink/[0.06] dark:bg-transparent">
        <div className="flex min-h-full min-w-fit justify-center p-6">
          <article
            ref={pageRef}
            className="relative h-fit shrink-0 bg-white shadow-md outline-none"
            tabIndex={-1}
            aria-label={t('viewer.pdfPage', { page: pageNum })}
          >
            <canvas ref={canvasRef} className="block" aria-hidden="true" />
            <div ref={textRef} className="absolute inset-0" />
          </article>
        </div>
      </div>
    </div>
  )
}
