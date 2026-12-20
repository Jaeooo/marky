import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * Props that give an element a tooltip. The Windows tab bar keeps the system tooltip: it is the
 * window's own page, so a tooltip drawn below it would sit behind the document view.
 */
export function tooltipProps(text: string | undefined): { 'data-tip'?: string; title?: string } {
  if (!text) return {}
  return window.marky.isTabBar ? { title: text } : { 'data-tip': text }
}

interface Shown {
  text: string
  rect: DOMRect
}

const SHOW_DELAY = 450
const GAP = 6
const EDGE = 8

/** One tooltip for the whole page: shows the `data-tip` of the element under the pointer or focus. */
export function TooltipHost(): JSX.Element | null {
  const [shown, setShown] = useState<Shown | null>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: Element | null = null
    const hide = (): void => {
      clearTimeout(timer)
      current = null
      setShown(null)
      setPlace(null)
    }
    const show = (el: Element, delay: number): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const text = el.getAttribute('data-tip')
        if (text && el.isConnected) setShown({ text, rect: el.getBoundingClientRect() })
      }, delay)
    }
    const tipOf = (event: Event): Element | null =>
      event.target instanceof Element ? event.target.closest('[data-tip]') : null
    const onOver = (event: PointerEvent): void => {
      const el = tipOf(event)
      if (el === current) return
      hide()
      if (el) {
        current = el
        show(el, SHOW_DELAY)
      }
    }
    const onFocus = (event: FocusEvent): void => {
      const el = tipOf(event)
      if (el && el.matches(':focus-visible')) {
        current = el
        show(el, 0)
      }
    }
    document.addEventListener('pointerover', onOver)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', hide)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('keydown', hide)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('keydown', hide)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  // Below the element, centered; above it when there is no room, and never past the window edge.
  useLayoutEffect(() => {
    const tip = ref.current
    if (!shown || !tip) return
    const { width, height } = tip.getBoundingClientRect()
    const { rect } = shown
    const left = Math.min(
      Math.max(EDGE, rect.left + rect.width / 2 - width / 2),
      window.innerWidth - width - EDGE
    )
    const below = rect.bottom + GAP
    const top = below + height + EDGE > window.innerHeight ? rect.top - GAP - height : below
    setPlace({ left, top })
  }, [shown])

  if (!shown) return null
  return (
    <div
      ref={ref}
      role="tooltip"
      className="ui-tooltip"
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? undefined : 'hidden'
      }}
    >
      {shown.text}
    </div>
  )
}
