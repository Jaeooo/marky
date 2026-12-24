import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { ReadingPosition } from '../../../shared/reading-position'
import { openFolds, topFor, unfoldedEnd, unfoldedTop } from '../folding/fold-view'

/** Scrolling saves at most this often; each save goes to main and the bookmark check. */
const SAVE_INTERVAL_MS = 150

interface Options {
  scrollRef: RefObject<HTMLDivElement>
  contentRef: RefObject<HTMLElement>
  documentKey: string | null
  initialPosition?: ReadingPosition
  initialAnchor?: string
  zoom: number
  ready?: boolean
  onChange: (position: ReadingPosition) => void
}

/** How far down the document can scroll, as if nothing were folded; nothing when it all fits. */
export function scrollEnd(scroller: HTMLElement, content: HTMLElement | null): number | undefined {
  return unfoldedEnd(content, scroller.scrollHeight - scroller.clientHeight) || undefined
}

/** Restore after layout, then follow only this document's actual scroll position. */
export function useReadingScroll({
  scrollRef,
  contentRef,
  documentKey,
  initialPosition,
  initialAnchor,
  zoom,
  ready = true,
  onChange
}: Options): void {
  const zoomRef = useRef(zoom)
  const changeRef = useRef(onChange)
  zoomRef.current = zoom
  changeRef.current = onChange

  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const content = contentRef.current
    const openingZoom = zoomRef.current
    if (!documentKey || !scroller || !content || !ready) return
    let restoring = true
    let appliedTop = 0
    let appliedLeft = 0
    let anchorRestored = false
    const save = (): void =>
      changeRef.current({
        zoom: zoomRef.current,
        scrollTop: unfoldedTop(content, scroller.scrollTop),
        scrollLeft: scroller.scrollLeft,
        end: scrollEnd(scroller, content)
      })
    const restore = (): void => {
      if (zoomRef.current !== (initialPosition?.zoom ?? openingZoom)) restoring = false
      if (!restoring) return
      let anchor: HTMLElement | null = null
      let id: string | undefined
      if (initialAnchor !== undefined) {
        try {
          id = decodeURIComponent(initialAnchor.slice(1))
          anchor = document.getElementById(id)
        } catch {
          // A malformed fragment falls back to the normal saved position.
        }
      }
      if (anchor && content.contains(anchor)) {
        openFolds(anchor)
        anchor.scrollIntoView({ block: 'start' })
        anchorRestored = true
      } else if (id === '' || (id?.toLowerCase() === 'top' && !anchor)) {
        scroller.scrollTop = 0
        scroller.scrollLeft = 0
        anchorRestored = true
      } else {
        scroller.scrollTop = topFor(content, initialPosition?.scrollTop ?? 0)
        scroller.scrollLeft = initialPosition?.scrollLeft ?? 0
      }
      appliedTop = scroller.scrollTop
      appliedLeft = scroller.scrollLeft
      if (anchorRestored) save()
    }
    // shortcut: a switch to another document within SAVE_INTERVAL_MS of the last scroll
    // drops that last bit; flushing on cleanup could save it under the next file's path.
    let saveTimer: ReturnType<typeof setTimeout> | undefined
    const saveSoon = (): void => {
      saveTimer ??= setTimeout(() => {
        saveTimer = undefined
        save()
      }, SAVE_INTERVAL_MS)
    }
    const stopRestoring = (): void => {
      restoring = false
    }
    const onScroll = (): void => {
      // Search/TOC navigation also takes ownership from the initial restoration.
      if (
        Math.abs(scroller.scrollTop - appliedTop) > 1 ||
        Math.abs(scroller.scrollLeft - appliedLeft) > 1
      )
        stopRestoring()
      if (anchorRestored || !restoring || scroller.scrollTop >= (initialPosition?.scrollTop ?? 0))
        saveSoon()
    }
    restore()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      window.addEventListener(event, stopRestoring, { passive: true })
    // Late images/diagrams can make the saved position reachable after first paint.
    const resize = new ResizeObserver(restore)
    resize.observe(content)
    resize.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      clearTimeout(saveTimer)
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
        window.removeEventListener(event, stopRestoring)
      resize.disconnect()
    }
  }, [documentKey, initialPosition, initialAnchor, ready, scrollRef, contentRef])

  useEffect(() => {
    const scroller = scrollRef.current
    if (initialPosition?.zoom === zoom) return
    if (documentKey && ready && scroller)
      changeRef.current({
        zoom,
        scrollTop: unfoldedTop(contentRef.current, scroller.scrollTop),
        scrollLeft: scroller.scrollLeft,
        end: scrollEnd(scroller, contentRef.current)
      })
  }, [zoom, documentKey, ready, initialPosition, scrollRef, contentRef])
}
