import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pageName, pageNameAndPlace } from '../../../shared/page-labels'
import type { BoxOf } from '../pdf/crop'
import { pageViewport } from '../pdf/viewport'

/** Drawn this wide, in CSS pixels; a wider sidebar shows more columns. */
const DRAW_WIDTH = 180

/** One page's picture, drawn while it is near the visible part of the list. */
function Thumbnail({
  doc,
  page,
  boxOf,
  onShape
}: {
  doc: PDFDocumentProxy
  page: number
  boxOf?: BoxOf
  onShape: (ratio: number) => void
}): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const shapeRef = useRef(onShape)
  shapeRef.current = onShape
  useEffect(() => {
    let cancelled = false
    let cancel: (() => void) | undefined
    void (async () => {
      const [pdfPage, box] = await Promise.all([doc.getPage(page), boxOf?.(page)])
      const canvas = ref.current
      const context = canvas?.getContext('2d')
      if (cancelled || !canvas || !context) return
      const ratio = window.devicePixelRatio || 1
      const natural = pageViewport(pdfPage, 1, box)
      const viewport = pageViewport(pdfPage, (DRAW_WIDTH * ratio) / natural.width, box)
      shapeRef.current(natural.width / natural.height)
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const task = pdfPage.render({ canvasContext: context, viewport })
      cancel = () => task.cancel()
      await task.promise
    })().catch(() => undefined) // Scrolled away, or a page that cannot be drawn: it stays blank.
    return () => {
      cancelled = true
      cancel?.()
    }
  }, [doc, page, boxOf])
  return <canvas ref={ref} className="block h-full w-full" aria-hidden="true" />
}

/** The sidebar's list of page pictures; a press goes to the page. */
export default function PdfThumbnails({
  doc,
  labels,
  scroller,
  current,
  boxOf,
  invert,
  onGo
}: {
  doc: PDFDocumentProxy
  /** The PDF's own names for its pages. */
  labels: string[] | null
  /** The element this list is in, which scrolls it. */
  scroller: HTMLElement
  /** The pages on screen. */
  current: number[]
  boxOf?: BoxOf
  invert: boolean
  onGo: (page: number) => void
}): JSX.Element {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState<ReadonlySet<number>>(new Set())
  const [shapes, setShapes] = useState<Record<number, number>>({})

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) =>
        setNear((prev) => {
          const next = new Set(prev)
          for (const { target, isIntersecting } of entries) {
            const page = Number((target as HTMLElement).dataset.thumbnail)
            if (isIntersecting) next.add(page)
            else next.delete(page)
          }
          return next
        }),
      { root: scroller, rootMargin: '50% 0px' }
    )
    listRef.current?.querySelectorAll('[data-thumbnail]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [doc, scroller])

  // Follow the reader, without moving the list while the page is in it.
  const [first] = current
  useEffect(() => {
    const item = listRef.current?.querySelector(`[data-thumbnail="${first}"]`)
    if (!item) return
    const at = item.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    if (at.top < view.top || at.bottom > view.bottom)
      scroller.scrollTop += at.top - view.top - (view.height - at.height) / 2
  }, [first, scroller])

  return (
    <div
      ref={listRef}
      className={`grid gap-3 px-3 pt-1 ${invert ? 'pdf-invert' : ''}`}
      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(6rem, 1fr))' }}
    >
      {Array.from({ length: doc.numPages }, (_, i) => i + 1).map((page) => (
        <button
          key={page}
          type="button"
          data-thumbnail={page}
          aria-label={t('viewer.pdfPage', { page: pageNameAndPlace(labels, page) })}
          aria-current={current.includes(page) ? 'page' : undefined}
          onClick={() => onGo(page)}
          className="group flex flex-col items-center gap-1 self-end text-ui-caption tabular-nums text-muted outline-none aria-[current]:text-ink"
        >
          <span
            className="block w-full overflow-hidden rounded-sm bg-line ring-1 ring-line group-hover:ring-control-line group-focus-visible:ring-2 group-focus-visible:ring-focus group-aria-[current]:ring-2 group-aria-[current]:ring-focus"
            style={{ aspectRatio: shapes[page] ?? shapes[1] ?? 0.75 }}
          >
            {near.has(page) && (
              <Thumbnail
                doc={doc}
                page={page}
                boxOf={boxOf}
                onShape={(ratio) =>
                  setShapes((prev) => (prev[page] === ratio ? prev : { ...prev, [page]: ratio }))
                }
              />
            )}
          </span>
          <span className="max-w-full truncate">{pageName(labels, page)}</span>
        </button>
      ))}
    </div>
  )
}
