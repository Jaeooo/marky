import { useEffect, useRef, useState, type RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { destinationTop, linkAt, resolveDestination, type PdfLink } from '../pdf/links'
import type { BoxOf } from '../pdf/crop'
import { placeOfLink, type PagePlace } from '../landing/places'
import { pageViewport } from '../pdf/viewport'
import PdfLinkCard from './PdfLinkCard'

/** The mouse moving further than this between press and release is a drag. */
const CLICK_SLACK = 4
/** The mouse rests this long on a link before its card shows, in ms. */
const REST_MS = 350
/** Time to move the mouse from the link into the card. */
const LEAVE_MS = 250

/** Follows the links of the PDF pages inside `areaRef`, and shows where they lead. */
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
  /** `top` and `left`: where on the page, from 0 to 1; `from`: where the link is. */
  onGo: (page: number, top: number, to: { left: number; from: PagePlace | null }) => void
}): JSX.Element | null {
  const [card, setCard] = useState<{ link: PdfLink; at: DOMRect; area: DOMRect } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const keepCard = (): void => clearTimeout(timer.current)
  const leaveCard = (): void => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCard(null), LEAVE_MS)
  }
  const goRef = useRef(onGo)
  goRef.current = onGo

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    let current = true
    let pressed: [number, number] | undefined
    /** The link the mouse is on. */
    let resting: HTMLElement | undefined
    const rest = (over: ReturnType<typeof linkAt>): void => {
      if (over?.element === resting) return
      resting = over?.element
      clearTimeout(timer.current)
      timer.current = setTimeout(
        () =>
          setCard(
            over
              ? {
                  link: over.link,
                  at: over.element.getBoundingClientRect(),
                  area: area.getBoundingClientRect()
                }
              : null
          ),
        over ? REST_MS : LEAVE_MS
      )
    }
    const close = (): void => {
      clearTimeout(timer.current)
      setCard(null)
    }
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
      close()
    }
    const onMove = (e: PointerEvent): void => {
      const over = e.buttons ? undefined : linkAt(e.target, e.clientX, e.clientY)
      rest(over)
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
      const from = placeOfLink(over.element)
      void (async () => {
        const place = await resolveDestination(doc, dest)
        if (!place || !current) return
        const [page, box] = await Promise.all([doc.getPage(place.page), boxOf?.(place.page)])
        const viewport = pageViewport(page, 1, box)
        if (!current) return
        const [x] = viewport.convertToViewportPoint(place.x, place.y ?? 0)
        goRef.current(place.page, destinationTop(place, viewport), {
          left: x / viewport.width,
          from
        })
      })().catch(() => undefined) // The document closed meanwhile.
    }
    const onOut = ({ relatedTarget }: PointerEvent): void => {
      // Into the card, which has already said so: this event comes after React's.
      if (relatedTarget instanceof Element && relatedTarget.closest('[data-link-card]'))
        resting = undefined
      else rest(undefined)
    }
    area.addEventListener('pointerdown', onDown)
    area.addEventListener('pointerleave', onOut)
    area.addEventListener('scroll', close, { passive: true })
    area.addEventListener('pointermove', onMove)
    area.addEventListener('click', onClick)
    return () => {
      current = false
      point()
      close()
      area.removeEventListener('pointerdown', onDown)
      area.removeEventListener('pointerleave', onOut)
      area.removeEventListener('scroll', close)
      area.removeEventListener('pointermove', onMove)
      area.removeEventListener('click', onClick)
    }
  }, [doc, areaRef, boxOf])

  return (
    card && (
      <PdfLinkCard
        key={`${card.at.x} ${card.at.y}`}
        doc={doc}
        {...card}
        onEnter={keepCard}
        onLeave={leaveCard}
      />
    )
  )
}
