import { useEffect, useRef, useState, type RefObject } from 'react'
import { markedRows, marksPath } from './scroll-marks'

const SVG = 'http://www.w3.org/2000/svg'
const RESIZE_SETTLE_MS = 150

/** How far down the scrolled content each match is, in pixels: a list, or a slow read of one. */
export type MatchTops = number[] | ((index: number) => number)

/**
 * Marks along the scroll bar that show where the matches are; the current one stands out.
 * Drawn once for a search and never while scrolling. The mouse goes through to the scroll bar.
 */
export function useScrollMarks(
  scrollRef: RefObject<HTMLElement>,
  count: number,
  activeIndex: number,
  /** Another one than before means new places. */
  tops: MatchTops | null
): void {
  const drawn = useRef<{ active: Element; rowOf: (index: number) => number } | null>(null)
  const [resizes, setResizes] = useState(0)

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || !tops || !count) return
    const track = scroller.clientHeight
    const width = scroller.offsetWidth - scroller.clientWidth
    const scale = track / scroller.scrollHeight
    // Everything is in view: there is no scroll bar to mark.
    if (!width || scale >= 1) return
    const rowOf = (index: number): number => {
      const top = typeof tops === 'function' ? tops(index) : tops[index]
      return Math.max(0, Math.min(track - 2, Math.round(top * scale) - 1))
    }
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('class', 'search-scroll-marks')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('width', String(width))
    svg.setAttribute('height', String(track))
    svg.style.top = `${scroller.offsetTop}px`
    const all = document.createElementNS(SVG, 'path')
    all.setAttribute('d', marksPath(markedRows(count, rowOf, typeof tops === 'function'), width))
    const active = document.createElementNS(SVG, 'rect')
    active.setAttribute('width', String(width))
    active.setAttribute('height', '4')
    svg.append(all, active)
    scroller.after(svg)
    drawn.current = { active, rowOf }

    // A new width gives the matches new places, and so new `tops`; a new height does not.
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      if (scroller.clientHeight !== track)
        timer = setTimeout(() => setResizes((count) => count + 1), RESIZE_SETTLE_MS)
    })
    observer.observe(scroller)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      svg.remove()
      drawn.current = null
    }
  }, [scrollRef, count, tops, resizes])

  useEffect(() => {
    if (drawn.current && activeIndex < count)
      drawn.current.active.setAttribute(
        'y',
        String(Math.max(0, drawn.current.rowOf(activeIndex) - 1))
      )
  }, [activeIndex, count, tops, resizes])
}
