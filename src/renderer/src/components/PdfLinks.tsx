import { useEffect, useRef, type RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { destinationTop, linkAt, resolveDestination } from '../pdf/links'
import type { BoxOf } from '../pdf/crop'
import { pageViewport } from '../pdf/viewport'

/** The mouse moving further than this between press and release is a drag. */
const CLICK_SLACK = 4

/** Follows the links of the PDF pages inside `areaRef`. */
export default function PdfLinks({
  doc,
  areaRef,
  boxOf,
  onGo
}: {
  doc: PDFDocumentProxy
  areaRef: RefObject<HTMLElement>
  /** The part of each page that shows. */
  boxOf?: BoxOf
  /** `top`: how far down the page, from 0 to 1. */
  onGo: (page: number, top: number) => void
}): null {
  const goRef = useRef(onGo)
  goRef.current = onGo

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    let current = true
    let pressed: [number, number] | undefined
    /** What shows the hand: the text over the link, as the mouse goes through the link. */
    let pointed: HTMLElement | undefined
    const point = (element?: HTMLElement): void => {
      if (pointed === element) return
      if (pointed) pointed.style.cursor = ''
      if (element) element.style.cursor = 'pointer'
      pointed = element
    }
    const onDown = (e: PointerEvent): void => {
      pressed = [e.clientX, e.clientY]
    }
    const onMove = (e: PointerEvent): void => {
      const over = !e.buttons && linkAt(e.target, e.clientX, e.clientY)
      point(over && e.target instanceof HTMLElement ? e.target : undefined)
    }
    const onClick = (e: MouseEvent): void => {
      const over = linkAt(e.target, e.clientX, e.clientY)
      if (!over) return
      e.preventDefault()
      if (e.shiftKey || e.altKey) return
      // The end of a drag that selected text is no click on it.
      if (
        e.detail &&
        pressed &&
        Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > CLICK_SLACK
      )
        return
      if ('url' in over.link) {
        void window.marky.openDocumentLink(over.link.url)
        return
      }
      const { dest } = over.link
      void (async () => {
        const place = await resolveDestination(doc, dest)
        if (!place || !current) return
        const [page, box] = await Promise.all([doc.getPage(place.page), boxOf?.(place.page)])
        const viewport = pageViewport(page, 1, box)
        if (current) goRef.current(place.page, destinationTop(place, viewport))
      })().catch(() => undefined) // The document closed meanwhile.
    }
    area.addEventListener('pointerdown', onDown)
    area.addEventListener('pointermove', onMove)
    area.addEventListener('click', onClick)
    return () => {
      current = false
      point()
      area.removeEventListener('pointerdown', onDown)
      area.removeEventListener('pointermove', onMove)
      area.removeEventListener('click', onClick)
    }
  }, [doc, areaRef, boxOf])

  return null
}
