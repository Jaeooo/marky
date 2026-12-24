import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject
} from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { ReadingPosition } from '../../../shared/reading-position'
import type { BoxOf } from './crop'
import { areaFinder, nearestArea } from './page-areas'
import { boxBetween, type Box } from './page-region'
import { pageViewport } from './viewport'
import {
  AREA_PAD,
  fitRatio,
  MAX_SCALE,
  MAX_TEXT_SCALE,
  scrollToArea,
  type Anchor,
  type Size
} from './zoom-area'

/** The mouse moving further than this draws a box; less is a click. */
const MIN_BOX = 8
const isMac = navigator.platform.toLowerCase().includes('mac')

interface Target {
  page: number
  /** In parts of the page, from 0 to 1. */
  box: Box
  /** Show all of it, rather than fill the width. */
  whole: boolean
  /** The widest the page may get, in px. */
  maxWidth: number
}

interface Options {
  doc: PDFDocumentProxy | null
  boxOf?: BoxOf
  scrollRef: RefObject<HTMLDivElement>
  /** The box with the pages. */
  pageRef: RefObject<HTMLElement>
  /** The size the pages are fitted to. */
  area: Size | null
  /** The zoom of the document, one of the steps, which is what is saved. */
  stepZoom: number
  /** The zoom that fits a part of a page to the window, while one is; never saved. */
  areaZoom: number | null
  onAreaZoom: (zoom: number | null) => void
  pageNum: number
  /** Whether the pages on screen are those of `pageNum`. */
  ready: boolean
  /** Changes with every drawing, page by page. */
  drawn: unknown
  /** How the pages are laid out: a change ends the zoom. */
  layout: string
  /** Shows a page that is not laid out, page by page. */
  showPage: (page: number) => void
  suspended: boolean
  /** Esc closes the search first. */
  searching: boolean
}

interface ZoomArea {
  /** Set while the view is on its way to another area: the old page stays until then. */
  moving: MutableRefObject<unknown>
  /** Ends the zoom where the reader is. */
  end: () => void
  /** What to save for a place: the document's own zoom, and a scroll that belongs to it. */
  toSaved: (position: ReadingPosition) => ReadingPosition
  /** The box being drawn. */
  overlay: JSX.Element | null
}

const pageAt = (x: number, y: number): HTMLElement | null =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-pdf-page]') ?? null

const center = ({ left, top, right, bottom }: Box): [number, number] => [
  (left + right) / 2,
  (top + bottom) / 2
]

/**
 * Fits a part of a page to the window: the column, figure or table under the mouse
 * (Ctrl+click, ⌘+click on a Mac, or the context menu), or a box drawn with the same key.
 * Space and PageDown then go on in reading order, and Esc returns.
 */
export function useZoomArea(options: Options): ZoomArea {
  const { doc, boxOf, scrollRef, pageRef, area, areaZoom, layout, pageNum, ready, drawn } = options
  const { suspended } = options
  const latest = useRef(options)
  latest.current = options
  const zoomed = areaZoom !== null
  const find = useMemo(() => (doc ? areaFinder(doc, boxOf) : null), [doc, boxOf])

  const target = useRef<Target | null>(null)
  const moving = useRef<{ anchor: Anchor; fitted: boolean } | null>(null)
  /** Where the reader was before, and the window's size then. */
  const origin = useRef<{ position: ReadingPosition; area: Size | null } | null>(null)
  const returning = useRef<{ top?: number; left: number } | null>(null)
  /** A later command overtakes one that still looks at its page. */
  const turn = useRef(0)
  /** Gives up the box being drawn. */
  const drop = useRef<() => void>()
  const [drag, setDrag] = useState<{ box: Box; origin: DOMRect } | null>(null)

  const pageOf = useCallback(
    (page: number) =>
      pageRef.current?.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`) ?? null,
    [pageRef]
  )

  /** Sets the zoom that the target needs and then, laid out with it, scrolls there. */
  const settle = useCallback((): void => {
    const scroller = scrollRef.current
    const move = moving.current
    const to = target.current
    const element = to && pageOf(to.page)
    const { stepZoom, areaZoom, onAreaZoom, ready } = latest.current
    if (!scroller || !move || !element || !ready) return
    const view = { width: scroller.clientWidth, height: scroller.clientHeight }
    const at = element.getBoundingClientRect()
    if (!move.fitted) {
      move.fitted = true
      const zoom = (areaZoom ?? stepZoom) * fitRatio(at, to.box, view, to.whole, to.maxWidth)
      if (zoom !== areaZoom) {
        onAreaZoom(zoom)
        return
      }
    }
    const corner = scroller.getBoundingClientRect()
    const page = {
      left: at.left - corner.left,
      top: at.top - corner.top,
      width: at.width,
      height: at.height
    }
    const by = scrollToArea(page, to.box, view, to.whole, move.anchor)
    scroller.scrollLeft += by.left
    scroller.scrollTop += by.top
    // Scaled for a resize, the pages lie differently once they are drawn anew.
    if (!pageRef.current?.style.transform) moving.current = null
  }, [scrollRef, pageRef, pageOf])

  const go = useCallback(
    (to: Target, anchor: Anchor): void => {
      const scroller = scrollRef.current
      if (!scroller) return
      const { stepZoom, areaZoom, area, pageNum, showPage } = latest.current
      if (areaZoom === null)
        origin.current = {
          position: {
            zoom: stepZoom,
            scrollTop: scroller.scrollTop,
            scrollLeft: scroller.scrollLeft,
            page: pageNum
          },
          area
        }
      target.current = to
      moving.current = { anchor, fitted: false }
      // Space, PageDown and the arrows scroll what has the focus.
      scroller.focus({ preventScroll: true })
      if (pageOf(to.page)) settle()
      else showPage(to.page)
    },
    [scrollRef, pageOf, settle]
  )

  const targetFor = useCallback(
    async (page: number, box: Box, whole: boolean): Promise<Target> => {
      const [proxy, shown] = await Promise.all([doc!.getPage(page), boxOf?.(page)])
      const scale = whole ? MAX_SCALE : MAX_TEXT_SCALE
      return { page, box, whole, maxWidth: pageViewport(proxy, scale, shown).width }
    },
    [doc, boxOf]
  )

  const end = useCallback((): void => {
    turn.current++
    target.current = moving.current = origin.current = null
    latest.current.onAreaZoom(null)
  }, [])

  /** The place from before, unless the reader went on to another page. */
  const isBack = useCallback(
    (): boolean =>
      origin.current !== null &&
      origin.current.position.page === latest.current.pageNum &&
      origin.current.area === latest.current.area,
    []
  )

  const back = useCallback((): void => {
    const from = origin.current?.position
    if (from)
      returning.current = { top: isBack() ? from.scrollTop : undefined, left: from.scrollLeft }
    end()
  }, [isBack, end])

  /** The column, figure or table at a point of the window. */
  const zoomAt = useCallback(
    async (x: number, y: number): Promise<void> => {
      const element = pageAt(x, y)
      const scroller = scrollRef.current
      if (!find || !element || !scroller) return
      const mine = ++turn.current
      const page = Number(element.dataset.pdfPage)
      const at = element.getBoundingClientRect()
      const [px, py] = [(x - at.left) / at.width, (y - at.top) / at.height]
      const top = scroller.getBoundingClientRect().top
      const { areas, blockAt } = await find(page)
      const column = nearestArea(areas, px, py) ?? { left: 0, top: 0, right: 1, bottom: 1 }
      const block = blockAt(column, py)
      const whole = block !== null && px >= block.left && px <= block.right
      const to = await targetFor(page, whole ? block : column, whole)
      if (mine !== turn.current) return
      const now = target.current
      if (now?.page === page && String(center(now.box)) === String(center(to.box))) back()
      else go(to, { y: py, at: y - top })
    },
    [find, scrollRef, targetFor, go, back]
  )

  /** On to the next area in reading order, or back to the one before. */
  const step = useCallback(
    async (direction: 1 | -1): Promise<void> => {
      const from = target.current
      const scroller = scrollRef.current
      if (!find || !doc || !from || !scroller) return
      const mine = ++turn.current
      const forward = direction === 1
      const show = async (page: number, box: Box, y?: number): Promise<void> => {
        const to = await targetFor(page, box, false)
        if (mine !== turn.current) return
        go(
          to,
          forward
            ? { y: y ?? box.top, at: AREA_PAD }
            : { y: y ?? box.bottom, at: scroller.clientHeight - AREA_PAD }
        )
      }
      let { page } = from
      let { areas } = await find(page)
      const column = nearestArea(areas, ...center(from.box))
      // After a figure or a drawn box, the rest of its column.
      if (from.whole && column) {
        const rest = forward ? column.bottom - from.box.bottom : from.box.top - column.top
        if (rest > 0.02) return show(page, column, forward ? from.box.bottom : from.box.top)
      }
      let next = column && areas[areas.indexOf(column) + direction]
      while (!next) {
        page += direction
        if (page < 1 || page > doc.numPages) return
        areas = (await find(page)).areas
        if (mine !== turn.current) return
        next = areas.at(forward ? 0 : -1)
      }
      return show(page, next)
    },
    [doc, find, scrollRef, targetFor, go]
  )

  /** The reader scrolled to another column by other means: go on from the one in view. */
  const resume = useCallback(
    async (direction: 1 | -1): Promise<void> => {
      const scroller = scrollRef.current
      if (!find || !scroller) return
      const mine = ++turn.current
      const view = scroller.getBoundingClientRect()
      const [x, y] = center(view)
      const element = pageAt(x, y)
      if (!element) return
      const page = Number(element.dataset.pdfPage)
      const at = element.getBoundingClientRect()
      const { areas } = await find(page)
      const box = nearestArea(areas, (x - at.left) / at.width, (y - at.top) / at.height)
      const to = box && (await targetFor(page, box, false))
      if (!to || mine !== turn.current) return
      target.current = to
      const more =
        direction === 1
          ? at.top + to.box.bottom * at.height - view.bottom
          : view.top - (at.top + to.box.top * at.height)
      if (more <= 1) return step(direction)
      // As far as the browser scrolls for these keys.
      scroller.scrollBy({ top: direction * scroller.clientHeight * 0.875, behavior: 'smooth' })
    },
    [find, scrollRef, targetFor, step]
  )

  // Laid out with the new zoom, or the next page is drawn: scroll there in the same frame.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const to = returning.current
    returning.current = null
    if (areaZoom === null && scroller && to) {
      scroller.scrollLeft = to.left
      if (to.top !== undefined) scroller.scrollTop = to.top
    }
    settle()
  }, [areaZoom, pageNum, ready, drawn, settle, scrollRef])

  // Another zoom step, or a place to go to, ended it.
  useLayoutEffect(() => {
    if (!zoomed) target.current = moving.current = origin.current = null
  }, [zoomed])

  // The next document has its own zoom.
  useLayoutEffect(() => end, [end])

  const laidOut = useRef(layout)
  useLayoutEffect(() => {
    if (laidOut.current !== layout) end()
    laidOut.current = layout
  }, [layout, end])

  // The window's size changed: fit the same area again, with the same line on top.
  useLayoutEffect(() => {
    const to = target.current
    const element = to && pageOf(to.page)
    const scroller = scrollRef.current
    if (!element || !scroller || moving.current) return
    const at = element.getBoundingClientRect()
    const y = (scroller.getBoundingClientRect().top - at.top) / at.height
    if (y > to.box.bottom || y + scroller.clientHeight / at.height < to.box.top) return
    moving.current = { anchor: { y, at: 0 }, fitted: false }
    settle()
  }, [area, pageOf, scrollRef, settle])

  // The next page is looked over ahead of time.
  useEffect(() => {
    if (!zoomed || !find || !doc) return
    if (pageNum < doc.numPages) void find(pageNum + 1).catch(() => undefined)
  }, [zoomed, find, doc, pageNum])

  useEffect(() => {
    if (!zoomed || suspended) return
    const onKey = (e: KeyboardEvent): void => {
      if (drop.current || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey)
        return
      const on = e.target instanceof Element ? e.target : null
      if (on?.closest('input, textarea, select, [contenteditable="true"], aside')) return
      if (e.key === 'Escape') {
        if (latest.current.searching) return
        e.preventDefault()
        back()
        return
      }
      const forward = e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)
      if (!forward && e.key !== 'PageUp' && e.key !== ' ') return
      if (e.key === ' ' && on?.closest('button, a, [role="button"]')) return
      const to = target.current
      const scroller = scrollRef.current
      if (!to || !scroller) return
      let onward = step
      if (!moving.current) {
        const view = scroller.getBoundingClientRect()
        const at = pageOf(to.page)?.getBoundingClientRect()
        const x = at && (center(view)[0] - at.left) / at.width
        const top = at ? at.top + to.box.top * at.height : 0
        const bottom = at ? at.top + to.box.bottom * at.height : 0
        if (!x || x < to.box.left || x > to.box.right || top > view.bottom || bottom < view.top)
          onward = resume
        // More of the column to come: the key scrolls, as always.
        else if ((forward ? bottom - view.bottom : view.top - top) > 1) return
      }
      e.preventDefault()
      if (!e.repeat && !moving.current) void onward(forward ? 1 : -1).catch(() => undefined)
    }
    // Before PdfView's own keys, which turn the page.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [zoomed, suspended, back, step, resume, pageOf, scrollRef])

  useEffect(() => {
    const scroller = scrollRef.current
    if (!doc || suspended || !scroller) return
    let pointed: [number, number] = [0, 0]
    const onMenu = (e: MouseEvent): void => {
      pointed = [e.clientX, e.clientY]
    }
    const offMenu = window.marky.onPdfZoomArea((action) => {
      if (action === 'back') back()
      else void zoomAt(...pointed).catch(() => undefined)
    })
    const onDown = (e: MouseEvent): void => {
      const key = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      const page = pageAt(e.clientX, e.clientY)
      if (e.button !== 0 || !key || e.altKey || e.shiftKey || !page || drop.current) return
      // Selects no text, and the click that follows opens no link.
      e.preventDefault()
      const start: [number, number] = [e.clientX, e.clientY]
      const view = scroller.getBoundingClientRect()
      const at = page.getBoundingClientRect()
      const bounds = {
        left: Math.max(at.left, view.left),
        top: Math.max(at.top, view.top),
        right: Math.min(at.right, view.left + scroller.clientWidth),
        bottom: Math.min(at.bottom, view.top + scroller.clientHeight)
      }
      const cover = scroller.parentElement!.getBoundingClientRect()
      let box: Box | null = null
      const move = (e: MouseEvent): void => {
        const drawn = boxBetween(start, [e.clientX, e.clientY], bounds)
        if (!box && Math.max(drawn.right - drawn.left, drawn.bottom - drawn.top) < MIN_BOX) return
        box = drawn
        setDrag({ box, origin: cover })
      }
      const up = (e: MouseEvent): void => {
        if (e.button !== 0) return
        drop.current?.()
        if (!box) {
          void zoomAt(...start).catch(() => undefined)
          return
        }
        if (box.right - box.left < MIN_BOX || box.bottom - box.top < MIN_BOX) return
        const part = {
          left: (box.left - at.left) / at.width,
          top: (box.top - at.top) / at.height,
          right: (box.right - at.left) / at.width,
          bottom: (box.bottom - at.top) / at.height
        }
        const mine = ++turn.current
        void targetFor(Number(page.dataset.pdfPage), part, true)
          .then((to) => mine === turn.current && go(to, { y: 0, at: 0 }))
          .catch(() => undefined)
      }
      const cancel = (e: KeyboardEvent): void => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopImmediatePropagation()
        drop.current?.()
      }
      const blur = (): void => drop.current?.()
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
      window.addEventListener('keydown', cancel, true)
      window.addEventListener('blur', blur)
      drop.current = () => {
        drop.current = undefined
        setDrag(null)
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        window.removeEventListener('keydown', cancel, true)
        window.removeEventListener('blur', blur)
      }
    }
    const onClick = (e: MouseEvent): void => {
      if (e.detail && (isMac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    scroller.addEventListener('contextmenu', onMenu, true)
    scroller.addEventListener('mousedown', onDown, true)
    scroller.addEventListener('click', onClick, true)
    return () => {
      drop.current?.()
      offMenu()
      scroller.removeEventListener('contextmenu', onMenu, true)
      scroller.removeEventListener('mousedown', onDown, true)
      scroller.removeEventListener('click', onClick, true)
    }
  }, [doc, suspended, scrollRef, zoomAt, targetFor, go, back])

  const toSaved = useCallback(
    (position: ReadingPosition): ReadingPosition => {
      const { areaZoom, stepZoom } = latest.current
      if (areaZoom === null) return position
      // Another page: its top, as a scroll at this zoom says nothing at the other.
      return isBack()
        ? origin.current!.position
        : { zoom: stepZoom, scrollTop: 0, scrollLeft: 0, page: position.page }
    },
    [isBack]
  )

  const overlay = drag && (
    <div className="absolute inset-0 z-20 cursor-crosshair overflow-hidden">
      <div
        // The shadow dims everything but the box, as when asking about a region.
        className="absolute rounded-sm border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
        style={{
          left: drag.box.left - drag.origin.left,
          top: drag.box.top - drag.origin.top,
          width: drag.box.right - drag.box.left,
          height: drag.box.bottom - drag.box.top
        }}
        data-zoom-box
      />
    </div>
  )
  return { moving, end, toSaved, overlay }
}
