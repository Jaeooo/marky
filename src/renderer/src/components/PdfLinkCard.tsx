import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pageInk } from '../pdf/crop'
import { destinationTop, resolveDestination, type PdfLink } from '../pdf/links'
import { pageViewport } from '../pdf/viewport'

const WIDTH = 560
const HEIGHT = 260
const GAP = 6

/** What a link leads to, beside it: the place in the PDF, which scrolls, or the web address. */
export default function PdfLinkCard({
  doc,
  link,
  at,
  area,
  onEnter,
  onLeave
}: {
  doc: PDFDocumentProxy
  link: PdfLink
  /** The link, and the part of the window the card has to stay in. */
  at: DOMRect
  area: DOMRect
  onEnter: () => void
  onLeave: () => void
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState('url' in link)
  const width = Math.min(WIDTH, area.width - 2 * GAP)

  useEffect(() => {
    if ('url' in link) return
    let cancelled = false
    let cancel: (() => void) | undefined
    void (async () => {
      const place = await resolveDestination(doc, link.dest)
      if (!place || cancelled) return
      const page = await doc.getPage(place.page)
      // Without the margins, so the text is about as big as in the document.
      const box = (await pageInk(page)) ?? undefined
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      if (cancelled || !canvas || !context) return
      const scale = width / pageViewport(page, 1, box).width
      const viewport = pageViewport(page, scale, box)
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.ceil(viewport.width * ratio)
      canvas.height = Math.ceil(viewport.height * ratio)
      canvas.style.height = `${viewport.height}px`
      const task = page.render({
        canvasContext: context,
        viewport,
        transform: [ratio, 0, 0, ratio, 0, 0]
      })
      cancel = () => task.cancel()
      await task.promise
      if (cancelled || !scrollRef.current) return
      scrollRef.current.scrollTop = destinationTop(place, viewport) * viewport.height - 2 * GAP
      setShown(true)
    })().catch(() => undefined) // Closed meanwhile, or a page that cannot be drawn: no card.
    return () => {
      cancelled = true
      cancel?.()
    }
  }, [doc, link, width])

  const below = area.bottom - at.bottom > HEIGHT + GAP || at.top - area.top < HEIGHT + GAP
  const side = below ? { top: at.bottom + GAP } : { bottom: window.innerHeight - at.top + GAP }
  const left = Math.max(area.left + GAP, Math.min(at.left, area.right - width - GAP))

  if ('url' in link)
    return (
      <p
        className="pointer-events-none fixed z-20 truncate rounded-control border border-line bg-panel px-2 py-1 text-ui-caption text-muted shadow-md"
        style={{ ...side, left, maxWidth: width }}
        aria-hidden="true"
      >
        {link.url}
      </p>
    )
  return (
    <div
      ref={scrollRef}
      className="fixed z-20 overflow-y-auto overflow-x-hidden overscroll-contain rounded-card border border-control-line bg-white shadow-xl"
      style={{ ...side, left, width, height: HEIGHT, visibility: shown ? undefined : 'hidden' }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      aria-hidden="true"
      data-link-card
    >
      <canvas ref={canvasRef} className="block w-full" />
    </div>
  )
}
