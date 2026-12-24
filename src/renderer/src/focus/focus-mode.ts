import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { FocusState } from '../../../shared/focus-mode'
import { lineKeeper } from './first-line'

/**
 * The document's side of focus mode (main/focus-mode.ts). What hides is taken out of the
 * flow with inline styles on itself: a class on something around the pages would restyle
 * every element of a PDF.
 */

/** Windows: the tab bar over the document, TAB_BAR_HEIGHT in main/tabs.ts. */
const TAB_BAR = window.marky.tabbed ? 40 : 0
/** The document's toolbar, h-10. */
const TOOLBAR = 40
/** The resized frame is due at once; without one the change does not wait longer than this. */
const RESIZE_MS = 400

let state: FocusState = { on: false, show: null }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const useFocusState = (): FocusState => useSyncExternalStore(subscribe, () => state)

export const inFocusMode = (): boolean => state.on

/** Ends focus mode, for a command whose panel it hides. True when it was on. */
export function leaveFocusMode(): boolean {
  if (state.on) window.marky.endFocusMode()
  return state.on
}

/** What holds the edges of the window: a pressed button, or the keys in a bar. */
const holding = new Set<string>()
function hold(what: string, on: boolean): void {
  const before = holding.size > 0
  if (on) holding.add(what)
  else holding.delete(what)
  if (state.on && before !== holding.size > 0) window.marky.holdFocusMode(!before)
}

/** Props for a bar above the document: the toolbar is row 0, a viewer's own bar row 1. */
export function useFocusBar(row: 0 | 1): {
  style?: CSSProperties
  onFocus?: () => void
  onBlur?: () => void
} {
  const { on, show } = useFocusState()
  if (!on) return {}
  return {
    style: {
      position: 'absolute',
      zIndex: 30,
      top: TAB_BAR + row * TOOLBAR,
      left: 0,
      right: 0,
      background: 'rgb(var(--color-canvas))',
      // Fills the tab bar's row for the moment until that shows. No part of the toolbar
      // may lie there: it drags the window, even where the tab bar is over it.
      boxShadow: row ? undefined : `0 -${TAB_BAR}px 0 rgb(var(--color-canvas))`,
      // Hidden, it must not drag the window either.
      ...(show === 'bars' ? {} : { visibility: 'hidden', WebkitAppRegion: 'no-drag' })
    } as CSSProperties,
    onFocus: () => hold('keys', true),
    onBlur: () => hold('keys', false)
  }
}

interface Options {
  /** The Markdown scroller and text, whose first line stays when the width changes. */
  scrollRef: RefObject<HTMLElement>
  articleRef: RefObject<HTMLElement>
  searchOpen: boolean
  railWidth: number
  sidebarWidth: number
}

/** Follows focus mode, and gives App the styles of what hides, shows or moves in it. */
export function useFocusMode({
  scrollRef,
  articleRef,
  searchOpen,
  railWidth,
  sidebarWidth
}: Options): {
  on: boolean
  rail?: CSSProperties
  sidebar?: CSSProperties
  document?: CSSProperties
  search?: CSSProperties
  agent?: CSSProperties
} {
  const { on, show } = useFocusState()

  useEffect(() => {
    let due: { state: FocusState; height: number | null; turn: number } | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const keepLine = lineKeeper()
    const change = (): void => {
      if (!due) return
      const { state: next, turn } = due
      const turned = next.on !== state.on
      due = undefined
      clearTimeout(timer)
      const apply = (): void => {
        state = next
        flushSync(() => listeners.forEach((listener) => listener()))
      }
      const [scroller, text] = [scrollRef.current, articleRef.current]
      if (turned && scroller && text) keepLine(scroller, text, apply)
      else apply()
      // Two frames later this one is on screen.
      requestAnimationFrame(() => requestAnimationFrame(() => window.marky.focusDrawn(turn)))
    }
    const resized = (): void => {
      if (due && Math.abs(window.innerHeight - (due.height ?? 0)) <= 1) change()
    }
    const off = window.marky.onFocusMode((next, height, turn) => {
      due = { state: next, height, turn }
      clearTimeout(timer)
      if (height === null || document.hidden) change()
      else {
        resized()
        timer = setTimeout(change, RESIZE_MS)
      }
    })
    window.addEventListener('resize', resized)
    return () => {
      off()
      clearTimeout(timer)
      window.removeEventListener('resize', resized)
    }
  }, [scrollRef, articleRef])

  const searchRef = useRef(searchOpen)
  searchRef.current = searchOpen
  useEffect(() => {
    if (!on) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      // Last, whatever the order of the listeners: Esc first closes what is open.
      setTimeout(() => {
        if (!event.defaultPrevented) leaveFocusMode()
      })
    }
    // Selecting text up to the edge brings nothing up. Only the main button: a context
    // menu takes the release of the other one.
    const press = (event: PointerEvent): void => {
      if (event.button === 0) hold('mouse', true)
    }
    const release = (): void => hold('mouse', false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('blur', release)
    // Esc inside an HTML page, which keeps its keys to itself.
    const offPageEscape = window.marky.onDocumentFindClose(() => {
      if (!searchRef.current) leaveFocusMode()
    })
    return () => {
      holding.clear()
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('blur', release)
      offPageEscape()
    }
  }, [on])

  const reach = railWidth + sidebarWidth
  useEffect(() => {
    if (show === 'sidebar') window.marky.reportFocusSidebar(reach)
  }, [show, reach])

  if (!on) return { on }
  const side: CSSProperties = {
    position: 'absolute',
    zIndex: 40,
    top: 0,
    bottom: 0,
    background: `rgb(var(--color-${window.marky.tabbed ? 'chrome' : 'canvas'}))`,
    visibility: show === 'sidebar' ? undefined : 'hidden'
  }
  const bars = show === 'bars'
  return {
    on,
    rail: { ...side, zIndex: 41, left: 0 },
    sidebar: {
      ...side,
      left: railWidth,
      width: sidebarWidth,
      boxShadow: '8px 0 24px rgb(0 0 0 / 0.12)'
    },
    document: { marginBottom: 0, borderRadius: 0 },
    search: { top: bars ? TAB_BAR + TOOLBAR + 8 : 12, zIndex: 31 },
    agent: { position: 'absolute', visibility: 'hidden', top: 0, bottom: 0, right: 0 }
  }
}
