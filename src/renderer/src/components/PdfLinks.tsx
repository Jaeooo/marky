import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { destinationTop, linkAt, resolveDestination, type PdfLink } from '../pdf/links'
import { captionFinder, type PlacedReference } from '../pdf/captions'
import type { BoxOf } from '../pdf/crop'
import { commentAt } from '../pdf/comment-marks'
import { referenceAt, underline } from '../pdf/reference-at'
import { placeOfLink, type PagePlace } from '../landing/places'
import { pageViewport } from '../pdf/viewport'
import PdfLinkCard from './PdfLinkCard'

/** The mouse moving further than this between press and release is a drag. */
const CLICK_SLACK = 4
/** The mouse rests this long on a link before its card shows, in ms. */
const REST_MS = 350
/** Time to move the mouse from the link into the card. */
const LEAVE_MS = 250

/** A link under the mouse, or a "Figure 3" in the text that was found to lead somewhere. */
interface Over {
  key: HTMLElement | PlacedReference
  link: PdfLink
  at: DOMRect
}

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
  useEffect(() => {
    if (!card) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      setCard(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [card])
  const goRef = useRef(onGo)
  goRef.current = onGo
  const captions = useMemo(() => captionFinder(doc), [doc])

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    let current = true
    let pressed: [number, number] | undefined
    /** The link the mouse is on. */
    let resting: Over['key'] | undefined
    const rest = (over?: Over): void => {
      if (over?.key === resting) return
      resting = over?.key
      clearTimeout(timer.current)
      timer.current = setTimeout(
        () =>
          setCard(
            over ? { link: over.link, at: over.at, area: area.getBoundingClientRect() } : null
          ),
        over ? REST_MS : LEAVE_MS
      )
    }
    /** The reference whose caption is looked for, until the mouse leaves it. */
    let wanted: PlacedReference | undefined
    const close = (): void => {
      wanted = undefined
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
    const find = async (reference: PlacedReference): Promise<PdfLink | null | undefined> => {
      wanted = reference
      const link = await captions.find(reference, () => wanted === reference)
      return wanted === reference ? link : undefined
    }
    let last: PointerEvent | undefined
    const overAt = ({ target, clientX: x, clientY: y }: PointerEvent): Over | undefined => {
      const real = linkAt(target, x, y)
      // A comment on the words comes first: PdfComments.tsx shows it.
      const text = real || commentAt(target, x, y) ? undefined : referenceAt(target, x, y)
      const reference = text?.reference
      const link = reference && captions.known(reference)
      if (reference !== wanted) {
        wanted = reference
        // Found: as if the mouse came onto it now.
        if (reference && link === undefined)
          void find(reference).then((found) => found && last && onMove(last))
      }
      underline(link ? text?.range : undefined)
      if (real)
        return { key: real.element, link: real.link, at: real.element.getBoundingClientRect() }
      return text && link ? { key: text.reference, link, at: text.at } : undefined
    }
    const onDown = (e: PointerEvent): void => {
      pressed = [e.clientX, e.clientY]
      close()
    }
    const onMove = (e: PointerEvent): void => {
      last = e
      const over = e.buttons ? undefined : overAt(e)
      if (e.buttons) underline()
      rest(over)
      point(over && e.target instanceof HTMLElement ? e.target : undefined)
    }
    const go = async (dest: unknown, from: PagePlace | null): Promise<void> => {
      const place = await resolveDestination(doc, dest)
      if (!place || !current) return
      const [page, box] = await Promise.all([doc.getPage(place.page), boxOf?.(place.page)])
      const viewport = pageViewport(page, 1, box)
      if (!current) return
      const [x] = viewport.convertToViewportPoint(place.x, place.y ?? 0)
      goRef.current(place.page, destinationTop(place, viewport), { left: x / viewport.width, from })
    }
    const onClick = (e: MouseEvent): void => {
      const over = linkAt(e.target, e.clientX, e.clientY)
      const text = over ? undefined : referenceAt(e.target, e.clientX, e.clientY)
      if (over) e.preventDefault()
      else if (!text || !document.getSelection()?.isCollapsed) return
      if (e.shiftKey || e.altKey) return
      // The end of a drag that selected text is no click on it.
      if (
        e.detail &&
        pressed &&
        Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > CLICK_SLACK
      )
        return
      if (over && 'url' in over.link) {
        void window.marky.openDocumentLink(over.link.url)
        return
      }
      const from = placeOfLink(over ? over.element : (e.target as Element))
      void (async () => {
        const link = over ? over.link : await find(text!.reference)
        if (link && 'dest' in link) await go(link.dest, from)
      })().catch(() => undefined) // The document closed meanwhile.
    }
    const onOut = ({ relatedTarget }: PointerEvent): void => {
      wanted = undefined
      underline()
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
      underline()
      close()
      area.removeEventListener('pointerdown', onDown)
      area.removeEventListener('pointerleave', onOut)
      area.removeEventListener('scroll', close)
      area.removeEventListener('pointermove', onMove)
      area.removeEventListener('click', onClick)
    }
  }, [doc, areaRef, boxOf, captions])

  return (
    card && (
      <PdfLinkCard
        key={`${card.at.x} ${card.at.y}`}
        doc={doc}
        boxOf={boxOf}
        {...card}
        onEnter={keepCard}
        onLeave={leaveCard}
      />
    )
  )
}
