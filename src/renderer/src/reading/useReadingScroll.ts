import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { ReadingPosition } from '../../../shared/reading-position'

interface Options {
  scrollRef: RefObject<HTMLDivElement>
  contentRef: RefObject<HTMLElement>
  documentKey: string | null
  initialPosition?: ReadingPosition
  zoom: number
  ready?: boolean
  onChange: (position: ReadingPosition) => void
}

/** Restore after layout, then follow only this document's actual scroll position. */
export function useReadingScroll({
  scrollRef,
  contentRef,
  documentKey,
  initialPosition,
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
    const save = (): void =>
      changeRef.current({
        zoom: zoomRef.current,
        scrollTop: scroller.scrollTop,
        scrollLeft: scroller.scrollLeft
      })
    const restore = (): void => {
      if (zoomRef.current !== (initialPosition?.zoom ?? openingZoom)) restoring = false
      if (!restoring) return
      scroller.scrollTop = initialPosition?.scrollTop ?? 0
      scroller.scrollLeft = initialPosition?.scrollLeft ?? 0
      appliedTop = scroller.scrollTop
      appliedLeft = scroller.scrollLeft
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
      if (!restoring || scroller.scrollTop >= (initialPosition?.scrollTop ?? 0)) save()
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
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
        window.removeEventListener(event, stopRestoring)
      resize.disconnect()
    }
  }, [documentKey, initialPosition, ready, scrollRef, contentRef])

  useEffect(() => {
    const scroller = scrollRef.current
    if (initialPosition?.zoom === zoom) return
    if (documentKey && ready && scroller)
      changeRef.current({
        zoom,
        scrollTop: scroller.scrollTop,
        scrollLeft: scroller.scrollLeft
      })
  }, [zoom, documentKey, ready, initialPosition, scrollRef])
}
