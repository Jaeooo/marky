import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'
import type { PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import { renderPdfPage } from '../pdf/render-page'
import { resizeWatch, setStandIn, standInTransform } from '../pdf/stand-in'
import type { PagePlace } from '../pdf/usePdfSearch'
import { pageViewport, type PageBox } from '../pdf/viewport'
import type { BoxOf } from '../pdf/crop'
import { turnSize, viewAbove } from '../pdf/rotation'
import { useTurnedCanvas } from '../pdf/usePdfRotation'
import type { PdfRotation, ReadingPosition } from '../../../shared/reading-position'

/** The page's p-6 breathing room on both sides. */
export const PAGE_MARGIN = 48
/** Space between the two pages of a spread: a book's gutter, not a gap. */
const PAIR_GAP = 4
/** Space between rows: the same thin gutter as between the pages of a row. */
const ROW_GAP = 4
const PAD = PAGE_MARGIN / 2

export interface PdfContinuousHandle {
  /** `top`: how far down the page, from 0 to 1. */
  scrollToPage: (page: number, top?: number) => void
  /** Back to a place read earlier; to its page's top if the pages lie differently now. */
  restore: (position: ReadingPosition) => void
}

export interface ContinuousLayout {
  /** Scroll offset that puts each row's top at the window's top, by row. */
  tops: number[]
  rowOf: (page: number) => number
  placeOf: PagePlace
}

interface Props {
  doc: PDFDocumentProxy
  scrollRef: RefObject<HTMLDivElement>
  contentRef: RefObject<HTMLElement>
  area: { width: number; height: number }
  zoom: number
  fit: 'page' | 'width'
  spread: boolean
  /** How far the reader has turned the pages; boxOf turns them the same. */
  rotation: PdfRotation
  /** The part of each page to show; all of it without. */
  boxOf?: BoxOf
  onPage: (page: number) => void
  onLayer: (page: number, layer: TextLayer | null) => void
  onLayout: (layout: ContinuousLayout) => void
}

type Size = [width: number, height: number, box?: PageBox]

/** One page, drawn only while its row is near the window. */
function PageSlot({
  doc,
  page,
  scale,
  rotation,
  boxOf,
  onSize,
  onLayer
}: {
  doc: PDFDocumentProxy
  page: number
  scale: number
  rotation: PdfRotation
  boxOf?: BoxOf
  onSize: (page: number, size: Size) => void
  onLayer: (page: number, layer: TextLayer | null) => void
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef(onSize)
  const layerRef = useRef(onLayer)
  sizeRef.current = onSize
  layerRef.current = onLayer
  useTurnedCanvas(canvasRef, rotation, textRef)

  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof renderPdfPage> | undefined
    void (async () => {
      try {
        const [pdfPage, box] = await Promise.all([doc.getPage(page), boxOf?.(page)])
        const canvas = canvasRef.current
        const text = textRef.current
        if (cancelled || !canvas || !text) return
        const natural = pageViewport(pdfPage, 1, box)
        sizeRef.current(page, [natural.width, natural.height, box])
        // A page already drawn redraws off screen and swaps, so it never blanks on a resize.
        const keep = canvas.hasAttribute('data-drawn')
        const surface = keep ? document.createElement('canvas') : canvas
        task = renderPdfPage(pdfPage, surface, text, scale, box)
        const layer = await task.promise
        if (cancelled) return
        if (keep) {
          canvas.width = surface.width
          canvas.height = surface.height
          canvas.getContext('2d')?.drawImage(surface, 0, 0)
        }
        // Fills its page box, so a new scale stretches the old picture until this redraw.
        canvas.style.width = '100%'
        canvas.style.height = '100%'
        if (layer) layerRef.current(page, layer)
      } catch {
        // A cancelled render (scrolled away, rescaled) is expected; a real failure
        // leaves the page blank rather than breaking the others.
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
      layerRef.current(page, null)
    }
  }, [doc, page, scale, boxOf])

  return (
    <>
      <canvas ref={canvasRef} className="block" aria-hidden="true" />
      <div ref={textRef} className="absolute inset-0" />
    </>
  )
}

/** The last row that starts at or above `y`. */
function rowIn(tops: number[], y: number): number {
  let low = 0
  let high = tops.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (tops[mid] <= y) low = mid
    else high = mid - 1
  }
  return low
}

/** Every page in one scrolling column. Placeholders are sized up front; only rows near the window draw. */
const PdfContinuous = forwardRef<PdfContinuousHandle, Props>(function PdfContinuous(
  {
    doc,
    scrollRef,
    contentRef,
    area,
    zoom,
    fit,
    spread,
    rotation,
    boxOf,
    onPage,
    onLayer,
    onLayout
  },
  handle
) {
  /** As the file has the pages, so a turn changes the layout at once. */
  const [sizes, setSizes] = useState<Record<number, Size>>({})
  const [visible, setVisible] = useState<ReadonlySet<number>>(new Set([0]))
  const perRow = spread ? 2 : 1
  const rows = Math.ceil(doc.numPages / perRow)

  // Page 1 (and 2 in a spread) set the scale; others start at page 1's size until they load.
  useEffect(() => {
    let cancelled = false
    void Promise.all(
      Array.from({ length: Math.min(perRow, doc.numPages) }, (_, i) =>
        Promise.all([doc.getPage(i + 1), boxOf?.(i + 1)])
      )
    ).then((pages) => {
      if (cancelled) return
      setSizes((prev) => {
        const next = { ...prev }
        pages.forEach(([page, box], i) => {
          const v = pageViewport(page, 1, box)
          next[i + 1] = [...turnSize([v.width, v.height], rotation), box]
        })
        return next
      })
    })
    return () => {
      cancelled = true
    }
  }, [doc, perRow, rotation, boxOf])

  const sizeOf = useCallback(
    (page: number): Size => {
      const [width, height, box] = sizes[page] ?? sizes[1] ?? [612, 792]
      return [...turnSize([width, height], rotation), box]
    },
    [sizes, rotation]
  )
  const pagesOf = useCallback(
    (row: number): number[] =>
      Array.from({ length: perRow }, (_, i) => row * perRow + i + 1).filter(
        (page) => page <= doc.numPages
      ),
    [doc.numPages, perRow]
  )

  // The first row's fit in an area of this size sets every page's scale.
  const fitOf = useCallback(
    (box: { width: number; height: number }): number => {
      const pages = pagesOf(0).map(sizeOf)
      const width = pages.reduce((sum, [w]) => sum + w, 0)
      const height = Math.max(...pages.map(([, h]) => h))
      // The gap does not scale. A row even 1px too wide brings a scrollbar, which makes the
      // window lower and the pages smaller, and the scrollbar goes again: they would shake.
      const toWidth = (box.width - PAGE_MARGIN - (pages.length - 1) * PAIR_GAP) / width
      return Math.max(
        fit === 'width' ? toWidth : Math.min(toWidth, (box.height - PAGE_MARGIN) / height),
        0.1
      )
    },
    [pagesOf, sizeOf, fit]
  )

  const { scale, tops, rowHeights } = useMemo(() => {
    const scale = zoom * fitOf(area)
    const rowHeights: number[] = []
    const tops: number[] = []
    let y = PAD
    for (let row = 0; row < rows; row++) {
      const pages = pagesOf(row).map(sizeOf)
      // Gaps between the pages of a row are in CSS px; only the pages scale.
      rowHeights.push(Math.max(...pages.map(([, h]) => h)) * scale)
      tops.push(y)
      y += rowHeights[row] + ROW_GAP
    }
    return { scale, tops, rowHeights }
  }, [area, fitOf, zoom, rows, pagesOf, sizeOf])

  // PdfView passes a new area only once a resize settles. Until then the pages scale with
  // the live size around the window's top, so they grow or shrink with a sliding panel.
  const fitRef = useRef(fitOf)
  fitRef.current = fitOf
  const areaRef = useRef(area)
  areaRef.current = area
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const resized = resizeWatch(scroller)
    const observer = new ResizeObserver(() => {
      const content = contentRef.current
      if (!resized() || !content) return
      const live = { width: scroller.clientWidth, height: scroller.clientHeight }
      const ratio = fitRef.current(live) / fitRef.current(areaRef.current)
      content.style.transformOrigin = `50% ${scroller.scrollTop}px`
      setStandIn(content, scroller, standInTransform(ratio, content.offsetWidth, live.width, 0))
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [scrollRef, contentRef])

  const layout = useMemo<ContinuousLayout>(() => {
    const rowOf = (page: number): number => Math.min(rows - 1, Math.floor((page - 1) / perRow))
    return {
      tops,
      rowOf,
      placeOf: (page) => {
        const [, height, box] = sizeOf(page)
        return { top: tops[rowOf(page)], height: height * scale, box }
      }
    }
  }, [tops, rows, perRow, sizeOf, scale])
  // Not before the pages' size is known: a saved place means nothing in a guessed layout.
  const measured = sizes[1] !== undefined
  useEffect(() => {
    if (measured) onLayout(layout)
  }, [measured, layout, onLayout])

  // Keep the reader's place when the scale changes (zoom, resize, fit mode).
  // Only the pages scale, not the space between them: far down a long document, scaling
  // the scroll as a whole would land somewhere else on the page.
  const placed = useRef({ scale, tops })
  // Read before the pages change: shorter, they would already cut it off near the end.
  const scrolled = placed.current.scale === scale ? 0 : (scrollRef.current?.scrollTop ?? 0)
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const before = placed.current
    placed.current = { scale, tops }
    if (before.scale === scale) return
    // The pages now lay out at the new scale, in the same frame the stand-in scale goes.
    setStandIn(contentRef.current, scroller, '')
    if (!scroller) return
    const ratio = scale / before.scale
    if (before.tops.length === tops.length) {
      const row = rowIn(before.tops, scrolled)
      const down = scrolled - before.tops[row]
      scroller.scrollTop = tops[row] + (down > 0 ? down * ratio : down)
    } else scroller.scrollTop = scrolled * ratio
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scrolled` belongs to this scale
  }, [scale, tops, scrollRef, contentRef])

  const rowAt = useCallback((y: number): number => rowIn(tops, y), [tops])

  useImperativeHandle(
    handle,
    () => ({
      scrollToPage: (page, top = 0) => {
        const row = layout.rowOf(page)
        const { clientHeight = 0 } = scrollRef.current ?? {}
        const above = viewAbove(rotation, clientHeight - PAGE_MARGIN)
        const down = Math.max(0, top * sizeOf(page)[1] * scale - above)
        scrollRef.current?.scrollTo({ top: Math.max(0, tops[row] + down - PAD) })
      },
      restore: ({ page = 1, scrollTop, scrollLeft }) => {
        const scroller = scrollRef.current
        if (!scroller) return
        const row = layout.rowOf(page)
        const same = rowAt(scrollTop + scroller.clientHeight / 3) === row
        scroller.scrollTo({
          top: same ? scrollTop : Math.max(0, tops[row] - PAD),
          left: scrollLeft
        })
      }
    }),
    [layout, sizeOf, scale, rotation, tops, rowAt, scrollRef]
  )

  // The current page is the one a third of the way down the window.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let frame = 0
    const update = (): void => {
      frame = 0
      onPage(rowAt(scroller.scrollTop + scroller.clientHeight / 3) * perRow + 1)
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    scroller.addEventListener('scroll', schedule, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [scrollRef, rowAt, perRow, onPage])

  // Rows within a window's height of the visible area draw.
  useEffect(() => {
    const scroller = scrollRef.current
    const content = contentRef.current
    if (!scroller || !content) return
    const observer = new IntersectionObserver(
      (entries) =>
        setVisible((prev) => {
          const next = new Set(prev)
          for (const entry of entries) {
            const row = Number((entry.target as HTMLElement).dataset.row)
            if (entry.isIntersecting) next.add(row)
            else next.delete(row)
          }
          return next.size === prev.size && [...next].every((row) => prev.has(row)) ? prev : next
        }),
      { root: scroller, rootMargin: '100% 0px' }
    )
    content.querySelectorAll('[data-row]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [scrollRef, contentRef, rows])

  const onSize = (page: number, shown: Size): void => {
    const [width, height, box] = shown
    const size: Size = [...turnSize([width, height], rotation), box]
    setSizes((prev) => {
      // Like page 1, as guessed: nothing to lay out again.
      const old = prev[page] ?? prev[1]
      return old &&
        Math.abs(old[0] - size[0]) < 0.5 &&
        Math.abs(old[1] - size[1]) < 0.5 &&
        String(old[2]) === String(size[2])
        ? prev
        : { ...prev, [page]: size }
    })
  }

  return (
    <article
      ref={contentRef}
      tabIndex={-1}
      // As wide as the pages, not the window: scaled while a panel slides, a full-width box
      // would spill past the edge, add a scrollbar and change the size it was scaled for.
      className="mx-auto flex w-fit flex-col items-center outline-none"
      style={{ gap: ROW_GAP, padding: PAD }}
    >
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          data-row={row}
          className="flex shrink-0"
          style={{ gap: PAIR_GAP, height: rowHeights[row] }}
        >
          {pagesOf(row).map((page) => {
            const [w, h] = sizeOf(page)
            return (
              <div
                key={page}
                className="relative bg-white shadow-md"
                data-pdf-page={page}
                style={{ width: w * scale, height: h * scale }}
              >
                {visible.has(row) && (
                  <PageSlot
                    doc={doc}
                    page={page}
                    scale={scale}
                    rotation={rotation}
                    boxOf={boxOf}
                    onSize={onSize}
                    onLayer={onLayer}
                  />
                )}
              </div>
            )
          })}
        </div>
      ))}
    </article>
  )
})

export default PdfContinuous
