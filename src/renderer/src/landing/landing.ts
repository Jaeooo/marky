import { unitOf, type Place } from './places'
import './landing.css'

/** The document stands still for this many frames: the jump has arrived. */
const STILL_FRAMES = 6
/** A page that takes longer to draw gets no mark: the reader has found the line by then. */
const WAIT_MS = 6000
/** What the reader does to move on before the jump has arrived. */
const MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
const SCROLL_KEYS = /^(Arrow|Page|Home$|End$| $)/

let stop = (): void => {}

/** Ends the mark there is, or the wait for it: the reader goes elsewhere. */
export const cancelLanding = (): void => stop()

/**
 * After a jump: once `scroller` stands still, the line it led to glows once. `find` gives the
 * line, null when there is none to show, and undefined while the document is not drawn yet.
 */
export function markLanding(scroller: HTMLElement, find: () => Place | null | undefined): void {
  stop()
  const mark = document.createElement('div')
  mark.className = 'landing-mark'
  mark.setAttribute('aria-hidden', 'true')
  const began = performance.now()
  let place: Place | undefined
  let still = 0
  let lastTop = scroller.scrollTop
  let frame = 0

  const onMove = (event: Event): void => {
    // Not the keys of a shortcut that jumped, which may still be held.
    if (event instanceof KeyboardEvent && !SCROLL_KEYS.test(event.key)) return
    end()
  }
  const heedMoves = (heed: boolean): void => {
    for (const move of MOVES)
      if (heed) window.addEventListener(move, onMove, { passive: true })
      else window.removeEventListener(move, onMove)
  }
  const end = (): void => {
    cancelAnimationFrame(frame)
    mark.remove()
    heedMoves(false)
  }

  /** Follows the line, which moves while pictures load, and grows with the zoom. */
  const follow = ({ anchor, left, top, right, bottom }: Place, root: HTMLElement): void => {
    const at = anchor.getBoundingClientRect()
    const from = root.getBoundingClientRect()
    const unit = unitOf(anchor)
    // While a side panel slides, the pages are scaled.
    const scale = from.width / root.offsetWidth
    mark.style.left = `${(at.left - from.left + left * unit) / scale + root.scrollLeft}px`
    mark.style.top = `${(at.top - from.top + top * unit) / scale + root.scrollTop}px`
    mark.style.width = `${((right - left) * unit) / scale}px`
    mark.style.height = `${((bottom - top) * unit) / scale}px`
  }
  const step = (): void => {
    if (place) {
      if (!place.anchor.isConnected || !mark.parentElement) return end()
      follow(place, mark.parentElement)
    } else {
      still = scroller.scrollTop === lastTop ? still + 1 : 0
      lastTop = scroller.scrollTop
      if (performance.now() - began > WAIT_MS || !scroller.isConnected) return end()
      const found = still < STILL_FRAMES ? undefined : find()
      if (found === null) return end()
      if (found) {
        const root = found.anchor.closest<HTMLElement>('[data-pdf-page]') ?? scroller
        const view = scroller.getBoundingClientRect()
        const { top } = found.anchor.getBoundingClientRect()
        const middle = top + ((found.top + found.bottom) / 2) * unitOf(found.anchor)
        if (middle < view.top || middle > view.bottom) return end()
        place = found
        follow(place, root)
        root.append(mark)
        heedMoves(false)
      }
    }
    frame = requestAnimationFrame(step)
  }
  mark.addEventListener('animationend', end)
  heedMoves(true)
  stop = end
  frame = requestAnimationFrame(step)
}
