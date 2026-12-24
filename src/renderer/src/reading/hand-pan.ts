/** What can be moved by hand: PDF pages, and images with `data-pan`. */
const VIEW = '[data-scroller], [data-pan]'
/** Here Space writes, presses or scrolls something else. */
const TAKES_SPACE =
  'input, textarea, select, button, a, summary, aside, [role="button"], [contenteditable="true"]'
/** The mouse moving less than this is a click. */
const SLACK = 3
/** Space held longer than this is no tap, in ms; a hand shows sooner, but not at every tap. */
const TAP_MS = 500
const HAND_MS = 150
/** How far the browser scrolls for Space, of the view's height. */
const PAGE = 0.875

const isImage = (view: HTMLElement): boolean => 'pan' in view.dataset
const isWider = (view: HTMLElement): boolean => view.scrollWidth > view.clientWidth + 1
const isLarger = (view: HTMLElement): boolean =>
  isWider(view) || view.scrollHeight > view.clientHeight + 1

/**
 * Moves an enlarged page or image with the mouse: with Space held, with the middle button,
 * or, for an image, just so. Space then scrolls when it is let go, as a hold is no scroll; a
 * page that fits across keeps Space as the browser has it. In a PDF the middle button does
 * this in place of Windows' autoscroll. Returns what ends it.
 */
export function installHandPan(): () => void {
  let space: { view: HTMLElement; target: EventTarget; shift: boolean; since: number } | null = null
  let drag: { view: HTMLElement; x: number; y: number; left: number; top: number } | null = null
  /** The hand was used: the click at the end is none, and Space was no tap. */
  let moved = false
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Over the view, for the hand alone: a cursor set on a page would restyle all its text. */
  let cover: HTMLElement | null = null

  const showHand = (view: HTMLElement, cursor: 'grab' | 'grabbing'): HTMLElement => {
    const { left, top } = view.getBoundingClientRect()
    if (!cover) {
      cover = document.createElement('div')
      // A dialog's own, as nothing else is above it.
      ;(view.closest('dialog') ?? document.body).append(cover)
    }
    cover.dataset.hand = cursor
    cover.style.cssText = `position: fixed; z-index: 50; left: ${left}px; top: ${top}px; width: ${view.clientWidth}px; height: ${view.clientHeight}px; cursor: ${cursor}`
    return cover
  }
  const hideHand = (): void => {
    clearTimeout(timer)
    cover?.remove()
    cover = null
  }
  // Of the window: a button that loses the focus sends one too.
  const onBlur = (e: FocusEvent): void => {
    if (e.target === window) stop()
  }
  const stop = (): void => {
    space = drag = null
    hideHand()
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!e.isTrusted || e.key !== ' ' || e.ctrlKey || e.altKey || e.metaKey || !e.target) return
    if (!space) {
      if (e.repeat || (e.target instanceof Element && e.target.closest(TAKES_SPACE))) return
      // The last one: a preview lies over the document.
      const view = [...document.querySelectorAll<HTMLElement>(VIEW)].at(-1)
      if (!view || getComputedStyle(view).visibility === 'hidden') return
      if (!(isImage(view) ? isLarger(view) : isWider(view))) return
      space = { view, target: e.target, shift: e.shiftKey, since: e.timeStamp }
      if (!drag) {
        timer = setTimeout(() => showHand(view, 'grab'), HAND_MS)
        moved = false
      }
    }
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key !== ' ' || !space) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const { view, target, shift, since } = space
    space = null
    if (drag) return
    hideHand()
    if (moved || e.timeStamp - since > TAP_MS) return
    // A tap after all. Whoever listens for Space gets it now; else it scrolls.
    const press = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      shiftKey: shift,
      bubbles: true,
      cancelable: true
    })
    if (target.dispatchEvent(press))
      view.scrollBy({ top: (shift ? -PAGE : PAGE) * view.clientHeight, behavior: 'smooth' })
  }

  const onPointerDown = (e: PointerEvent): void => {
    if (drag) return
    moved = false
    const target = e.target as Element
    const view = target === cover ? space?.view : target.closest<HTMLElement>(VIEW)
    if (!view || !isLarger(view) || e.pointerType === 'touch') return
    const byHand = e.button === 1 || (e.button === 0 && space?.view === view)
    if (!byHand && !(e.button === 0 && isImage(view))) return
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const { left, top } = view.getBoundingClientRect()
    // Its scrollbars.
    if (e.clientX >= left + view.clientWidth || e.clientY >= top + view.clientHeight) return
    drag = {
      view,
      x: e.clientX,
      y: e.clientY,
      left: view.scrollLeft,
      top: view.scrollTop
    }
    // A link or a selection does not begin here.
    if (byHand) e.stopImmediatePropagation()
    if (!space) return
    moved = true
    showHand(view, 'grabbing').setPointerCapture(e.pointerId)
  }
  // No selection and no autoscroll; the click of the middle button stays.
  const onMouseDown = (e: MouseEvent): void => {
    if (!drag || (e.button === 0 && !space)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const onPointerMove = (e: PointerEvent): void => {
    if (!drag) {
      const view = (e.target as Element).closest?.<HTMLElement>('[data-pan]')
      if (view) view.style.cursor = isLarger(view) ? 'grab' : ''
      return
    }
    // Let go where no event came from.
    if (!e.buttons) return endDrag()
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y]
    if (!moved && Math.hypot(dx, dy) < SLACK) return
    if (!moved) showHand(drag.view, 'grabbing').setPointerCapture(e.pointerId)
    moved = true
    e.stopImmediatePropagation()
    drag.view.scrollLeft = drag.left - dx
    drag.view.scrollTop = drag.top - dy
  }
  const endDrag = (): void => {
    if (!drag) return
    const { view } = drag
    drag = null
    if (space) showHand(view, 'grab')
    else hideHand()
  }
  const onClick = (e: MouseEvent): void => {
    if (!moved || !e.detail) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  const events = [
    ['keydown', onKeyDown],
    ['keyup', onKeyUp],
    ['pointerdown', onPointerDown],
    ['mousedown', onMouseDown],
    ['pointermove', onPointerMove],
    ['pointerup', endDrag],
    ['pointercancel', endDrag],
    ['click', onClick],
    ['auxclick', onClick],
    ['blur', onBlur]
  ] as [string, EventListener][]
  // Before anyone else, so that a drag is seen by none.
  for (const [name, listener] of events) window.addEventListener(name, listener, true)
  return () => {
    stop()
    for (const [name, listener] of events) window.removeEventListener(name, listener, true)
  }
}
