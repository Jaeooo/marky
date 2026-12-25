import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import {
  findPage,
  pageName,
  pageNameAndPlace,
  pagePlace,
  usefulPageLabels
} from '../../../shared/page-labels'
import {
  restoredPage,
  type PdfRotation,
  type ReadingPosition
} from '../../../shared/reading-position'
import { useReadingScroll } from '../reading/useReadingScroll'
import { renderPdfPage } from '../pdf/render-page'
import { resizeWatch, scalePages, setStandIn, standInTransform } from '../pdf/stand-in'
import { keepSelectionSteady } from '../pdf/steady-selection'
import { placeIn, rotatedBoxes, viewAbove } from '../pdf/rotation'
import { usePdfRotation } from '../pdf/usePdfRotation'
import { useFocusBar } from '../focus/focus-mode'
import { usePdfCover } from '../covers/draw-cover'
import { usePdfSearch } from '../pdf/usePdfSearch'
import { useZoomArea } from '../pdf/useZoomArea'
import { pageViewport } from '../pdf/viewport'
import { cropper } from '../pdf/crop'
import { wheelTurner } from '../pdf/wheel-turn'
import { cancelLanding, markLanding } from '../landing/landing'
import { leaveBy, linkLeftBy } from '../landing/left'
import { headingOnPage, placeAtTop, placeOnPage, type PagePlace } from '../landing/places'
import { loadPdfOutline, type PdfOutlineItem } from '../pdf/outline'
import { guessPdfOutline, topOnPage } from '../pdf/guess-outline'
import type { PagePoint } from '../pdf/heading-guess'
import type { DocumentSearchController } from '../search/search-controller'
import PdfComments from './PdfComments'
import PdfLinks from './PdfLinks'
import PdfPageRoom, { NAME_ROOM } from './PdfPageRoom'
import PdfPassword from './PdfPassword'
import PdfThumbnails from './PdfThumbnails'
import PdfProgress from '../progress/PdfProgress'
import type { ReadingProgress } from '../../../shared/settings'
import PdfContinuous, {
  PAGE_MARGIN,
  type ContinuousLayout,
  type PdfContinuousHandle
} from './PdfContinuous'
import {
  ChevronLeftIcon,
  ContinuousIcon,
  CropIcon,
  FitPageIcon,
  FitWidthIcon,
  IconButton,
  InvertIcon,
  SpreadIcon
} from './ui'
import './PdfView.css'

/** Quiet time after the last resize before pages redraw at the new size. */
const RESIZE_SETTLE_MS = 150

interface DrawnFit {
  /** Pages and fit mode drawn; a redraw for the same view only changed size. */
  view: string
  start: number
  /** The zoom the pages are laid out at; a redraw at it may still be on its way. */
  zoom: number
  rotation: PdfRotation
  area: { width: number; height: number }
  mode: string
  /** The drawn pages' natural size at scale 1, side by side. */
  width: number
  height: number
  gaps: number
}

/** The fit the page-by-page view gives the drawn pages in an area of this size. */
function fitScale(fit: DrawnFit, area: { width: number; height: number }): number {
  const toWidth = (area.width - PAGE_MARGIN - fit.gaps) / fit.width
  return Math.max(
    fit.mode === 'width' ? toWidth : Math.min(toWidth, (area.height - PAGE_MARGIN) / fit.height),
    0.1
  )
}

interface Props {
  data: Uint8Array
  path: string
  zoom: number
  /** The zoom while a part of a page is fitted to the window, in place of `zoom`. */
  areaZoom: number | null
  onAreaZoom: (zoom: number | null) => void
  /** Show two pages side by side, (1, 2), (3, 4)... */
  spread: boolean
  onSpreadChange: (spread: boolean) => void
  /** One scrolling column of every page, or one page (or pair) at a time. */
  continuous: boolean
  onContinuousChange: (continuous: boolean) => void
  /** What 100% means: the whole page in view, or the page as wide as the window. */
  fit: 'page' | 'width'
  onFitChange: (fit: 'page' | 'width') => void
  /** Show the pages without their margins. */
  crop: boolean
  onCropChange: (crop: boolean) => void
  /** Dark theme only: turn the white pages dark. */
  invert: boolean
  onInvertChange: (invert: boolean) => void
  initialPosition?: ReadingPosition
  /** Back, forward or a bookmark led to that position. */
  arrived?: boolean
  /** Set anew for each place that back, forward or a bookmark leads to in this PDF. */
  goTo: ReadingPosition | null
  /** Where the sidebar wants the list of pages; none while it shows something else. */
  pagesSlot: HTMLElement | null
  /** The same for the list of comments, and whether the PDF has any. */
  commentsSlot: HTMLElement | null
  onComments: (found: boolean) => void
  /** Where the reader's progress is written, and how. */
  progressSlot: HTMLElement | null
  progress: ReadingProgress
  /** What opened this protected file earlier. */
  savedPassword?: string
  suspended: boolean
  onSearchChange: (path: string, search: DocumentSearchController) => void
  /** The PDF's bookmarks or the headings in its text, with the function that jumps to them. */
  onOutline: (
    items: PdfOutlineItem[],
    go: (page: number, at?: PagePoint, title?: string) => void
  ) => void
  /** Holds the loaded document while it is open, for the information window. */
  docRef: MutableRefObject<PDFDocumentProxy | null>
  /** The page being read, for the outline's current entry. */
  onPageChange: (page: number) => void
}

/** Space between the two pages of a spread (gap-1). */
const PAGE_GAP = 4

export default function PdfView({
  data,
  path,
  zoom: stepZoom,
  areaZoom,
  onAreaZoom,
  spread,
  onSpreadChange,
  continuous,
  onContinuousChange,
  fit: fitMode,
  onFitChange,
  crop,
  onCropChange,
  invert,
  onInvertChange,
  initialPosition,
  arrived,
  goTo,
  pagesSlot,
  commentsSlot,
  onComments,
  progressSlot,
  progress,
  savedPassword,
  suspended,
  onSearchChange,
  onOutline,
  docRef,
  onPageChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const zoom = areaZoom ?? stepZoom
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  // The PDF's own names for its pages; null when it has none.
  const [labels, setLabels] = useState<string[] | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { rotation, settle } = usePdfRotation(path, scrollRef, suspended)
  const cropOf = useMemo(() => (doc && crop ? cropper(doc) : undefined), [doc, crop])
  const boxOf = useMemo(
    () => (doc ? rotatedBoxes(doc, cropOf, rotation) : undefined),
    [doc, cropOf, rotation]
  )
  useEffect(() => {
    docRef.current = doc
    return () => {
      docRef.current = null
    }
  }, [doc, docRef])
  const [pageNum, setPageNum] = useState(1)
  const [pagePosition, setPagePosition] = useState(initialPosition)
  // What is drawn: the first page shown, the zoom, and each page's text layer.
  const [drawn, setDrawn] = useState<{
    start: number
    zoom: number
    rotation: number
    layers: Record<number, TextLayer>
  } | null>(null)
  // Continuous mode: each drawn page's text layer, and where each row sits.
  const [layers, setLayers] = useState<Record<number, TextLayer>>({})
  const [layout, setLayout] = useState<ContinuousLayout | null>(null)
  const [contPosition, setContPosition] = useState<ReadingPosition | undefined | null>(null)
  const continuousRef = useRef<PdfContinuousHandle>(null)
  const [error, setError] = useState<string | null>(null)
  // Set while a protected file waits for its password.
  const [locked, setLocked] = useState<{ wrong: boolean; unlock: (password: string) => void }>()
  const passwordRef = useRef(savedPassword)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const canvas2Ref = useRef<HTMLCanvasElement>(null)
  const text2Ref = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  // Size of the reading area; 100% zoom fits a whole page inside it.
  const [area, setArea] = useState<{ width: number; height: number } | null>(null)
  // What the drawn pages were fitted to, so a resize can scale them until they redraw.
  const drawnFit = useRef<DrawnFit | null>(null)
  const shownRef = useRef({ doc, pageNum, zoom, area, rotation })
  shownRef.current = { doc, pageNum, zoom, area, rotation }
  const zoomAreaRef = useRef<ReturnType<typeof useZoomArea>>()
  const lastScroll = useRef<ReadingPosition>()
  const savePosition = useCallback(
    (position: ReadingPosition) => {
      lastScroll.current = position
      const place = { ...position, page: pageNum, rotation, end: doc?.numPages }
      window.marky.saveReadingPosition(path, zoomAreaRef.current?.toSaved(place) ?? place)
    },
    [path, pageNum, rotation, doc]
  )
  // Scrolling is saved a moment before the page it led to is known: once more then.
  useEffect(() => {
    if (continuous && doc && lastScroll.current) savePosition(lastScroll.current)
  }, [continuous, doc, savePosition])

  // In a spread the left page is the odd one; pageNum may be either (search lands on the right).
  const start = spread && pageNum % 2 === 0 ? pageNum - 1 : pageNum
  useEffect(() => onPageChange(pageNum), [pageNum, onPageChange])
  const hasRight = spread && doc !== null && start + 1 <= doc.numPages
  const isDrawn = drawn?.start === start && drawn.zoom === zoom && drawn.rotation === rotation
  // On screen, though maybe scaled until it is drawn at the zoom.
  const isPlaced = drawnFit.current?.start === start && drawnFit.current.rotation === rotation

  // Page by page, a new zoom scales what is drawn until the sharp drawing is ready.
  useLayoutEffect(() => {
    const fit = drawnFit.current
    if (!fit || fit.start !== start || fit.zoom === zoom) return
    scalePages(pageRef.current, scrollRef.current, zoom / fit.zoom)
    fit.zoom = zoom
    // eslint-disable-next-line react-hooks/exhaustive-deps -- another page is drawn anew
  }, [zoom])

  // Continuous: restore once the rows are laid out. A position saved page by page, or with
  // the pages laid out another way, is not in its page's row: it lands on that row's top.
  useEffect(() => {
    if (!continuous || !layout || contPosition !== null) return
    const pos = pagePosition
    const row = layout.rowOf(pos?.page ?? 1)
    // The current page is the one a third of the way down the window.
    const middle = (pos?.scrollTop ?? 0) + (scrollRef.current?.clientHeight ?? 0) / 3
    const inside =
      (row === 0 || middle >= layout.tops[row]) && middle < (layout.tops[row + 1] ?? Infinity)
    setContPosition(
      pos && !inside ? { ...pos, scrollTop: Math.max(0, layout.tops[row] - PAGE_MARGIN / 2) } : pos
    )
  }, [continuous, layout, contPosition, pagePosition])
  const firstContinuous = useRef(true)
  useEffect(() => {
    // Switching layouts carries the current page across.
    if (firstContinuous.current) {
      firstContinuous.current = false
      return
    }
    setPagePosition({ zoom: stepZoom, scrollTop: 0, scrollLeft: 0, page: pageNum })
    setContPosition(null)
    setLayout(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a layout switch resets this
  }, [continuous, crop])

  useReadingScroll({
    scrollRef,
    contentRef: pageRef,
    documentKey: continuous ? `${path}:all` : `${path}:${start}`,
    initialPosition: continuous ? (contPosition ?? undefined) : pagePosition,
    zoom,
    ready: continuous ? contPosition !== null : isPlaced,
    onChange: savePosition
  })
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || !(continuous || isDrawn) || !settle(PAGE_MARGIN)) return
    const { scrollTop, scrollLeft } = scroller
    // The place to restore too, or useReadingScroll would go back to the one before.
    setPagePosition({ zoom, scrollTop, scrollLeft, page: pageNum, rotation })
    savePosition({ zoom, scrollTop, scrollLeft })
  }, [continuous, isDrawn, rotation, settle, savePosition, zoom, pageNum])

  const navigate = useCallback(
    (page: number) => {
      if (!doc || page === pageNum) return
      cancelLanding()
      const target = restoredPage(page, doc.numPages)
      if (continuous) {
        // Scrolling reports the new current page back.
        continuousRef.current?.scrollToPage(target)
        return
      }
      setPagePosition(undefined)
      setPageNum(target)
    },
    [doc, pageNum, continuous]
  )
  // A link or an outline entry: unlike turning pages, back returns from it.
  const [jump, setJump] = useState<{ page: number; top: number } | null>(null)
  const jumpTo = (
    page: number,
    top = 0,
    { left = 0, title, from }: { left?: number; title?: string; from?: PagePlace | null } = {}
  ): void => {
    const scroller = scrollRef.current
    if (!doc || !scroller) return
    const { scrollTop, scrollLeft } = scroller
    const place = { zoom, scrollTop, scrollLeft, page: pageNum, rotation }
    const position = zoomAreaRef.current?.toSaved(place) ?? place
    window.marky.rememberPlace(path, position)
    if (from) leaveBy(path, position, from)
    zoomAreaRef.current?.end()
    const target = restoredPage(page, doc.numPages)
    // What gives only a page has no line to show.
    markLanding(scroller, () => {
      if (top) return placeOnPage(scroller, { page: target, top, left })
      return title ? headingOnPage(scroller, target, title) : null
    })
    if (continuous) {
      continuousRef.current?.scrollToPage(target, top)
      return
    }
    setPagePosition(undefined)
    setPageNum(target)
    setJump({ page: target, top })
  }
  const jumpRef = useRef(jumpTo)
  jumpRef.current = jumpTo
  const jumpToHeading = (page: number, at?: PagePoint, title?: string): void => {
    if (!doc || !at) return jumpTo(page, 0, { title })
    void topOnPage(doc, page, at, boxOf).then(
      (top) => jumpRef.current(page, top),
      () => undefined // The document closed meanwhile.
    )
  }
  const jumpToHeadingRef = useRef(jumpToHeading)
  jumpToHeadingRef.current = jumpToHeading
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!jump || !isDrawn || !scroller) return
    const page = pageRef.current?.querySelector<HTMLElement>(`[data-pdf-page="${jump.page}"]`)
    if (page) {
      const above = page.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      const view = viewAbove(rotation, scroller.clientHeight - PAGE_MARGIN)
      const down = Math.max(0, jump.top * page.offsetHeight - view)
      scroller.scrollTop += above + down - PAGE_MARGIN / 2
    }
    setJump(null)
  }, [jump, isDrawn, rotation])

  const restoredRef = useRef(false)
  restoredRef.current = continuous ? contPosition !== null : isDrawn
  /** Back, forward or a bookmark: the link the reader had left by glows, or the first line. */
  const markReturn = (position: ReadingPosition): void => {
    const scroller = scrollRef.current
    if (!scroller) return
    const from = linkLeftBy<PagePlace>(path, position)
    markLanding(scroller, () => {
      if (!restoredRef.current) return
      return from ? placeOnPage(scroller, from) : placeAtTop(scroller)
    })
  }
  useEffect(() => {
    if (arrived && initialPosition) markReturn(initialPosition)
    return cancelLanding
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each opening
  }, [initialPosition])
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!goTo || !doc || !scroller) return
    markReturn(goTo)
    const place = placeIn(rotation, goTo)
    if (continuous) {
      continuousRef.current?.restore(place)
      return
    }
    // Saved in continuous view, the scroll is down the whole document, not down this page.
    const height = (scroller.scrollHeight * goTo.zoom) / (drawnFit.current?.zoom ?? zoom)
    setJump(null)
    setPagePosition(place.scrollTop > height ? { ...place, scrollTop: 0 } : place)
    setPageNum(restoredPage(goTo.page, doc.numPages))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each place
  }, [goTo])
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const guessedRef = useRef<PdfOutlineItem[]>([])
  useEffect(() => {
    if (!doc) return
    const closed = new AbortController()
    const publish = (items: PdfOutlineItem[]): void => {
      if (!closed.signal.aborted)
        onOutline(items, (page, at, title) => jumpToHeadingRef.current(page, at, title))
    }
    const read = loadPdfOutline(doc).catch(() => [])
    void read.then(async (items) => {
      // After a change on disk the old guess stays up until the new one is ready.
      publish(items.length ? items : guessedRef.current)
      const area = scrollRef.current
      if (items.length || !area) return
      const guessed = await guessPdfOutline(doc, area, closed.signal).catch(() => [])
      if (closed.signal.aborted) return
      guessedRef.current = guessed
      publish(guessed)
    })
    return () => closed.abort()
  }, [doc, onOutline])
  const onLayer = useCallback((page: number, layer: TextLayer | null) => {
    setLayers((prev) => {
      if (layer) return { ...prev, [page]: layer }
      if (!(page in prev)) return prev
      const rest = { ...prev }
      delete rest[page]
      return rest
    })
  }, [])
  const searchRendered = useMemo(() => {
    if (continuous)
      return Object.entries(layers).map(([page, layer]) => ({ page: Number(page), zoom, layer }))
    return isDrawn && drawn
      ? Object.entries(drawn.layers).map(([page, layer]) => ({ page: Number(page), zoom, layer }))
      : []
  }, [continuous, layers, isDrawn, drawn, zoom])
  const search = usePdfSearch({
    doc,
    labels,
    data,
    page: pageNum,
    rendered: searchRendered,
    suspended,
    loadFailed: Boolean(error),
    placeOf: continuous ? layout?.placeOf : undefined,
    navigate,
    pageRef,
    scrollRef
  })
  const zoomArea = useZoomArea({
    doc,
    boxOf,
    scrollRef,
    pageRef,
    area,
    stepZoom,
    areaZoom,
    onAreaZoom,
    pageNum,
    ready: continuous ? layout !== null : isPlaced,
    drawn,
    layout: `${continuous} ${spread} ${fitMode} ${crop} ${rotation}`,
    showPage: navigate,
    suspended,
    searching: search.isOpen
  })
  zoomAreaRef.current = zoomArea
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
            page: shown.pageNum,
            rotation: shown.rotation
          }
        : initialPosition && placeIn(shown.rotation, initialPosition)
    setDoc(null)
    setError(null)
    setLocked(undefined)
    setDrawn(null)
    setLayers({})
    setContPosition(null)
    setLayout(null)
    setPagePosition(position)
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        const workerUrl = await import('pdfjs-dist/build/pdf.worker.mjs?url')
        if (cancelled) return
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default
        // pdf.js moves these bytes to its worker (this array is left empty), so the
        // page never holds a big PDF twice. Each `data` is loaded once: main sends
        // new bytes with every open and every change on disk.
        loadingTask = pdfjs.getDocument({ data, password: passwordRef.current })
        let typed: string | undefined
        loadingTask.onPassword = (answer: (password: string) => void, reason: number) => {
          if (cancelled) return
          setLocked({
            wrong: typed !== undefined && reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD,
            unlock: (password) => {
              typed = password
              setLocked(undefined)
              answer(password)
            }
          })
        }
        const loaded = await loadingTask.promise
        if (cancelled) return
        if (typed !== undefined) {
          passwordRef.current = typed
          window.marky.reportPdfPassword(path, typed)
        }
        // Before the document shows, so its first page number is already the right one.
        const names = usefulPageLabels(await loaded.getPageLabels().catch(() => null))
        if (cancelled) return
        window.marky.reportPageLabels(path, names)
        setLabels(names)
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
  }, [data, initialPosition, path])

  const enlarged = zoom > 1
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = (): void =>
      setArea((a) =>
        a?.width === el.clientWidth && a.height === el.clientHeight
          ? a
          : { width: el.clientWidth, height: el.clientHeight }
      )
    const resized = resizeWatch(el)
    // Pages redraw at a new size only once a resize settles: a sliding side panel or a
    // dragged window edge resizes every frame, and pdf.js cannot draw that fast. Until
    // then the drawn pages stay centered and move with the edge.
    // Enlarged pages do not refit for the scrollbars they bring; back at 100% they do.
    let timer: ReturnType<typeof setTimeout> | undefined
    if (!shownRef.current.area) measure()
    else if (!enlarged) timer = setTimeout(measure, RESIZE_SETTLE_MS)
    const observer = new ResizeObserver(() => {
      const isResize = resized()
      if (!isResize && enlarged) return
      // Meanwhile the pages scale with the area, so they grow or shrink with the edge.
      const fit = drawnFit.current
      const page = pageRef.current
      if (isResize && fit && page) {
        const ratio =
          fitScale(fit, { width: el.clientWidth, height: el.clientHeight }) /
          fitScale(fit, fit.area)
        setStandIn(
          page,
          el,
          standInTransform(ratio, page.offsetWidth, el.clientWidth, PAGE_MARGIN / 2)
        )
      }
      clearTimeout(timer)
      timer = setTimeout(measure, RESIZE_SETTLE_MS)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [enlarged])

  useEffect(() => {
    if (continuous) drawnFit.current = null
    if (!doc || !area || continuous) return
    // Only the area, the zoom or the rotation changed: draw off screen and swap, so the pages
    // shown stay up instead of blanking. A new page blanks to its shimmer, unless the reader
    // goes to a part of it: then it appears there at once.
    const view = `${start} ${hasRight} ${fitMode} ${crop}`
    const keep =
      drawnFit.current !== null && (drawnFit.current.view === view || zoomArea.moving.current)
    if (!keep) {
      drawnFit.current = null
      setStandIn(pageRef.current, scrollRef.current, '')
    }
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
    if (!keep) {
      textRef.current?.replaceChildren()
      text2Ref.current?.replaceChildren()
    }
    void (async () => {
      try {
        const numbers = hasRight ? [start, start + 1] : [start]
        const [pages, boxes] = await Promise.all([
          Promise.all(numbers.map((n) => doc.getPage(n))),
          Promise.all(numbers.map((n) => boxOf?.(n)))
        ])
        if (cancelled) return
        const targets: [HTMLCanvasElement | null, HTMLDivElement | null][] = [
          [canvasRef.current, textRef.current],
          [canvas2Ref.current, text2Ref.current]
        ]
        if (targets.slice(0, pages.length).some(([c, t]) => !c || !t)) return
        // The pair's own sizes set the fit, so mixed page sizes still fill the area.
        const natural = pages.map((page, index) => pageViewport(page, 1, boxes[index]))
        const width = natural.reduce((sum, v) => sum + v.width, 0)
        const height = Math.max(...natural.map((v) => v.height))
        const toWidth = (area.width - PAGE_MARGIN - (pages.length - 1) * PAGE_GAP) / width
        const fit =
          fitMode === 'width' ? toWidth : Math.min(toWidth, (area.height - PAGE_MARGIN) / height)
        const scale = zoom * Math.max(fit, 0.1)
        const surfaces = pages.map((_, index) =>
          keep ? document.createElement('canvas') : targets[index][0]!
        )
        // Text for a turned page would stick out of the old one.
        const texts = pages.map((_, index) =>
          keep ? document.createElement('div') : targets[index][1]!
        )
        pages.forEach((page, index) => {
          tasks.push(renderPdfPage(page, surfaces[index], texts[index], scale, boxes[index]))
        })
        const layers = await Promise.all(tasks.map((task) => task.promise))
        if (cancelled || layers.some((layer) => !layer)) return
        if (keep)
          surfaces.forEach((surface, index) => {
            const canvas = targets[index][0]!
            canvas.width = surface.width
            canvas.height = surface.height
            canvas.style.width = surface.style.width
            canvas.style.height = surface.style.height
            canvas.getContext('2d')?.drawImage(surface, 0, 0)
            targets[index][1]!.replaceChildren(texts[index])
            canvas.setAttribute('data-drawn', '')
          })
        // In the same frame as the swap, so the pages never show at twice the scale.
        setStandIn(pageRef.current, scrollRef.current, '')
        drawnFit.current = {
          view,
          start,
          zoom,
          rotation,
          area,
          mode: fitMode,
          width,
          height,
          gaps: (pages.length - 1) * PAGE_GAP
        }
        setDrawn({
          start,
          zoom,
          rotation,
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
  }, [
    doc,
    start,
    hasRight,
    zoom,
    area,
    fitMode,
    continuous,
    crop,
    rotation,
    boxOf,
    zoomArea.moving
  ])

  const changePage = (delta: number): void => {
    navigate(start + delta * (spread ? 2 : 1))
  }
  const onPage = useCallback((page: number) => setPageNum(page), [])

  useEffect(keepSelectionSteady, [])
  usePdfCover(doc, path, scrollRef)

  // Left and right arrows turn the page, unless a field has the keys or a zoomed page
  // scrolls sideways. Alt+arrows stay with back and forward. Page by page, PageUp and
  // PageDown turn the page once the current one is scrolled to its end, and Home and
  // End go to the first and last page (continuous view scrolls there on its own). Up and
  // down turn the page only when all of it is in view: on a taller one they scroll.
  const changePageRef = useRef(changePage)
  changePageRef.current = changePage
  useEffect(() => {
    if (suspended) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const scroller = scrollRef.current
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (scroller && scroller.scrollWidth > scroller.clientWidth) return
        e.preventDefault()
        changePageRef.current(e.key === 'ArrowRight' ? 1 : -1)
        return
      }
      if (continuous || !scroller) return
      const atTop = scroller.scrollTop <= 0
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      if ((e.key === 'PageDown' && atBottom) || (e.key === 'PageUp' && atTop)) {
        e.preventDefault()
        changePageRef.current(e.key === 'PageDown' ? 1 : -1)
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        navigateRef.current(e.key === 'Home' ? 1 : Number.MAX_SAFE_INTEGER)
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && atTop && atBottom) {
        // In the Ask panel they scroll the conversation.
        if (target?.closest('aside')) return
        e.preventDefault()
        changePageRef.current(e.key === 'ArrowDown' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [suspended, continuous])

  // The wheel too turns a page that is fully in view.
  useEffect(() => {
    const scroller = scrollRef.current
    if (suspended || continuous || !scroller) return
    const turn = wheelTurner()
    const onWheel = (e: WheelEvent): void => {
      // Ctrl zooms, a sideways swipe is not a turn, and a drag selects text on this page.
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.buttons) return
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      if (scroller.scrollHeight > scroller.clientHeight + 1) return
      const delta = turn(e.deltaY, e.timeStamp)
      if (delta) changePageRef.current(delta)
    }
    scroller.addEventListener('wheel', onWheel, { passive: true })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [suspended, continuous])
  const focusBar = useFocusBar(1)
  const lastShown = start + (hasRight ? 1 : 0)

  if (error)
    return (
      <div className="flex h-full items-center justify-center text-ui-body text-muted">
        {t('viewer.pdfFailed', { error })}
      </div>
    )

  return (
    <div className={`relative flex h-full flex-col ${invert ? 'pdf-invert' : ''}`}>
      {doc && <PdfLinks doc={doc} areaRef={scrollRef} boxOf={boxOf} onGo={jumpTo} />}
      <PdfComments
        doc={doc}
        labels={labels}
        ready={searchRendered.length > 0}
        areaRef={scrollRef}
        boxOf={boxOf}
        slot={commentsSlot}
        onFound={onComments}
        onGo={jumpTo}
      />
      {doc &&
        pagesSlot &&
        createPortal(
          <PdfThumbnails
            key={path}
            doc={doc}
            labels={labels}
            scroller={pagesSlot}
            current={hasRight ? [start, start + 1] : [start]}
            rotation={rotation}
            boxOf={boxOf}
            invert={invert}
            onGo={jumpTo}
          />,
          pagesSlot
        )}
      {zoomArea.overlay}
      {doc && progressSlot && progress !== 'off' && scrollRef.current && (
        <PdfProgress
          doc={doc}
          scroller={scrollRef.current}
          slot={progressSlot}
          mode={progress}
          layout={continuous ? layout : null}
          first={start}
          shown={hasRight ? 2 : 1}
        />
      )}
      {locked && <PdfPassword wrong={locked.wrong} onSubmit={locked.unlock} />}
      <div
        {...focusBar}
        className="flex shrink-0 items-center justify-center gap-1.5 border-b border-line py-1 text-ui-caption text-muted"
      >
        <IconButton
          size="sm"
          disabled={!doc || start <= 1}
          onClick={() => changePage(-1)}
          label={t('viewer.previousPage')}
        >
          <ChevronLeftIcon />
        </IconButton>
        <PdfPageRoom labels={labels} spread={spread}>
          <span className="flex items-center tabular-nums">
            <PageField
              name={pageName(labels, start)}
              find={labels ? (text) => findPage(labels, text, lastShown) : undefined}
              disabled={!doc}
              label={t('viewer.goToPage')}
              onGo={(page) => navigate(page)}
            />
            {/* Both pages on screen read in the field's colour; the total stays muted. */}
            {hasRight && (
              <span className={`text-ink ${labels ? `truncate ${NAME_ROOM}` : ''}`}>
                –{pageName(labels, start + 1)}
              </span>
            )}
            <span className="ml-1 shrink-0">
              {pagePlace(labels, hasRight ? [start, start + 1] : [start], doc?.numPages)}
            </span>
          </span>
        </PdfPageRoom>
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
          aria-pressed={continuous}
          onClick={() => onContinuousChange(!continuous)}
          label={t('viewer.continuous')}
          className="ml-3"
        >
          <ContinuousIcon />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => onFitChange(fitMode === 'page' ? 'width' : 'page')}
          label={t(fitMode === 'page' ? 'viewer.fitWidth' : 'viewer.fitPage')}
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
        <IconButton
          size="sm"
          aria-pressed={crop}
          onClick={() => onCropChange(!crop)}
          label={t('viewer.cropPdf')}
        >
          <CropIcon />
        </IconButton>
        <IconButton
          size="sm"
          aria-pressed={invert}
          onClick={() => onInvertChange(!invert)}
          label={t('viewer.invertPdf')}
        >
          <InvertIcon />
        </IconButton>
      </div>
      {/* Light theme: a gray desk, so the white paper reads as a page and not as more screen.
          Darker than the sidebar's chrome color, or the two merge into one gray. */}
      <div
        ref={scrollRef}
        data-scroller
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-auto bg-line outline-none dark:bg-transparent"
        // As wide as the window, a page can just fit without the scrollbar and not with it.
        style={continuous || fitMode === 'width' ? { scrollbarGutter: 'stable' } : undefined}
      >
        {continuous ? (
          doc &&
          area && (
            <PdfContinuous
              key={String(crop)}
              ref={continuousRef}
              rotation={rotation}
              boxOf={boxOf}
              doc={doc}
              scrollRef={scrollRef}
              contentRef={pageRef}
              area={area}
              zoom={zoom}
              fit={fitMode}
              spread={spread}
              onPage={onPage}
              onLayer={onLayer}
              onLayout={setLayout}
            />
          )
        ) : (
          <div className="flex min-h-full min-w-fit justify-center p-6">
            <article
              ref={pageRef}
              className="flex h-fit shrink-0 origin-top gap-1 outline-none"
              tabIndex={-1}
              aria-label={t('viewer.pdfPage', { page: pageNameAndPlace(labels, start) })}
            >
              <div className="relative bg-white shadow-md" data-pdf-page={start}>
                <canvas ref={canvasRef} className="block" aria-hidden="true" />
                <div ref={textRef} className="absolute inset-0" />
              </div>
              {hasRight && (
                <div className="relative bg-white shadow-md" data-pdf-page={start + 1}>
                  <canvas ref={canvas2Ref} className="block" aria-hidden="true" />
                  <div ref={text2Ref} className="absolute inset-0" />
                </div>
              )}
            </article>
          </div>
        )}
      </div>
    </div>
  )
}

/** The page number, typed over to jump: Enter goes, Esc or leaving puts it back. */
function PageField({
  name,
  find,
  disabled,
  label,
  onGo
}: {
  name: string
  /** For a PDF that names its pages: the page meant by any text. Without it only numbers go in. */
  find?: (text: string) => number | undefined
  disabled: boolean
  label: string
  onGo: (page: number) => void
}): JSX.Element {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      inputMode={find ? 'text' : 'numeric'}
      aria-label={label}
      title={label}
      disabled={disabled}
      value={text ?? name}
      // As wide as the number shown, so "1–2 / 26" reads as one run, not a gap after a box.
      style={
        find
          ? undefined
          : { width: `calc(${Math.max(1, (text ?? name).length)}ch + 0.25rem + 1px)` }
      }
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const { value } = e.currentTarget
        setText(find ? value : value.replace(/\D/g, ''))
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => {
        // Enter also ends the writing of a Korean syllable.
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') {
          const target = find ? find(text ?? name) : Number(text)
          if (target) onGo(target)
          setText(null)
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          setText(null)
          e.currentTarget.blur()
        }
      }}
      className={`rounded-field bg-transparent pl-1 pr-px text-right text-ink outline-none hover:bg-ink/[0.06] focus:bg-ink/[0.06] focus-visible:ring-1 focus-visible:ring-focus disabled:text-muted ${find ? `min-w-3 text-ellipsis [field-sizing:content] ${NAME_ROOM}` : ''}`}
    />
  )
}
