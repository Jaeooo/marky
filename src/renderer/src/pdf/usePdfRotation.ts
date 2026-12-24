import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { PdfRotation } from '../../../shared/reading-position'
import { addRotation, savedRotation, saveRotation, turnPoint, type PagePoint } from './rotation'

/** Where on the window the place to keep is: in the middle, as far down as the current page. */
const lookAt = (view: DOMRect): [number, number] => [view.width / 2, view.height / 3]

interface Place {
  page: string
  /** On the page as the file has it. */
  point: PagePoint
}

const pageElement = (scroller: HTMLElement, page: string): HTMLElement | null =>
  scroller.querySelector(`[data-pdf-page="${page}"]`)

/** The place the reader looks at, on the closest page. */
function placeInView(scroller: HTMLElement, rotation: PdfRotation): Place | null {
  const view = scroller.getBoundingClientRect()
  const [x, y] = lookAt(view)
  let best: { page: HTMLElement; point: PagePoint; away: number } | undefined
  for (const page of scroller.querySelectorAll<HTMLElement>('[data-pdf-page]')) {
    const at = page.getBoundingClientRect()
    const px = Math.min(at.width, Math.max(0, view.left + x - at.left))
    const py = Math.min(at.height, Math.max(0, view.top + y - at.top))
    const away = Math.hypot(at.left + px - view.left - x, at.top + py - view.top - y)
    if (!best || away < best.away) best = { page, point: [px / at.width, py / at.height], away }
  }
  if (!best) return null
  const back = ((360 - rotation) % 360) as PdfRotation
  return { page: best.page.dataset.pdfPage!, point: turnPoint(best.point, back) }
}

/**
 * The rotation the reader gives this file's pages, kept for the file. `settle` goes once the
 * pages are laid out turned: it brings back the place that was in view, and tells if it did.
 */
export function usePdfRotation(
  path: string,
  scrollRef: RefObject<HTMLElement>,
  suspended: boolean
): { rotation: PdfRotation; settle: (margin: number) => boolean } {
  const [rotation, setRotation] = useState(() => savedRotation(path))
  const wanted = useRef(rotation)
  const pending = useRef<Place | null>(null)
  /** After a turn, until the reader scrolls: four turns end where they began. */
  const settled = useRef<{ place: Place; top: number; left: number } | null>(null)

  useEffect(() => {
    if (suspended) return
    return window.marky.onPdfRotate((by) => {
      const scroller = scrollRef.current
      if (scroller && !pending.current) {
        const last = settled.current
        const stayed =
          last &&
          Math.abs(last.top - scroller.scrollTop) < 1 &&
          Math.abs(last.left - scroller.scrollLeft) < 1 &&
          pageElement(scroller, last.place.page)
        pending.current = stayed ? last.place : placeInView(scroller, wanted.current)
      }
      wanted.current = addRotation(wanted.current, by)
      saveRotation(path, wanted.current)
      setRotation(wanted.current)
    })
  }, [path, scrollRef, suspended])

  const settle = useCallback(
    (margin: number): boolean => {
      const scroller = scrollRef.current
      const place = pending.current
      const page = place && scroller && pageElement(scroller, place.page)
      if (!page) return false
      pending.current = null
      const view = scroller.getBoundingClientRect()
      const at = page.getBoundingClientRect()
      const [x, y] = lookAt(view)
      const [px, py] = turnPoint(place.point, wanted.current)
      // All of the page, if it fits.
      const down = at.height + margin <= scroller.clientHeight ? margin / 2 : y - py * at.height
      scroller.scrollTop += at.top - view.top - down
      scroller.scrollLeft += at.left - view.left + px * at.width - x
      settled.current = { place, top: scroller.scrollTop, left: scroller.scrollLeft }
      return true
    },
    [scrollRef]
  )

  return { rotation, settle }
}

/**
 * Turns a page's picture with the page at once; it is drawn anew after that. Its text goes
 * meanwhile: as it was, it would stick out of the turned page.
 */
export function useTurnedCanvas(
  ref: RefObject<HTMLCanvasElement>,
  rotation: PdfRotation,
  textRef?: RefObject<HTMLElement>
): void {
  const shown = useRef(rotation)
  useLayoutEffect(() => {
    const canvas = ref.current
    const by = rotation - shown.current
    shown.current = rotation
    if (!by || !canvas?.width || !canvas.height) return
    textRef?.current?.replaceChildren()
    const { width, height } = canvas
    const picture = document.createElement('canvas')
    picture.width = width
    picture.height = height
    picture.getContext('2d')?.drawImage(canvas, 0, 0)
    if (by % 180) {
      canvas.width = height
      canvas.height = width
    }
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(1, 0, 0, 1, canvas.width / 2, canvas.height / 2)
    context.rotate((by * Math.PI) / 180)
    context.clearRect(-width / 2, -height / 2, width, height)
    context.drawImage(picture, -width / 2, -height / 2)
    context.resetTransform()
  }, [ref, textRef, rotation])
}
