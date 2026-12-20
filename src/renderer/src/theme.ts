import type { ThemeState } from '../../preload'

let switchId = 0

/** Wall-clock milliseconds, comparable between the tab bar's and a document's processes. */
const wallClock = (): number => performance.timeOrigin + performance.now()

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 *
 * A light/dark change sweeps the new theme in from the window's left edge (View
 * Transitions API). The sweep can only start once the page has drawn the new theme,
 * so on a long document it starts later.
 *
 * `follow` (Windows tab bar): resolves with the wall-clock time the document below
 * started its sweep. The bar gets its sweep ready at once, holds it at the start, and
 * then plays it from that moment, skipping the time already gone, so at every instant
 * both views show the same edge.
 *
 * Resolves with the wall-clock time this page's sweep started (undefined if none).
 */
export function applyRootTheme(
  state: ThemeState,
  follow?: Promise<number | undefined>
): Promise<number | undefined> {
  const root = document.documentElement
  const id = ++switchId
  const apply = (): void => {
    if (root.classList.contains('dark') !== state.dark) {
      // Colors change in one step: no element fades on its own while the rest has switched.
      root.classList.add('theme-switching')
      requestAnimationFrame(() =>
        requestAnimationFrame(() => root.classList.remove('theme-switching'))
      )
    }
    root.classList.toggle('dark', state.dark)
    // The clear theme is styled in globals.css off this attribute; the alpha
    // rides along as a custom property so stepping it repaints nothing else.
    // Windows tabs are separate views that the window's acrylic can't reach,
    // so the clear theme paints opaque there.
    const clear = state.mode === 'clear' && !window.marky.isTabBar && !window.marky.tabbed
    root.dataset.clear = clear ? 'true' : 'false'
    root.style.setProperty('--app-opacity', String(clear ? state.opacity : 1))
  }

  // No sweep for a page's first theme, a hidden tab (no frames run there), or
  // reduced motion.
  const firstPaint = root.dataset.themed === undefined
  root.dataset.themed = ''
  if (
    root.classList.contains('dark') === state.dark ||
    firstPaint ||
    document.hidden ||
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply()
    return Promise.resolve(undefined)
  }

  return document.startViewTransition(apply).ready.then(
    () => {
      const sweep = grow()
      if (!follow) return wallClock()
      sweep.pause()
      void follow.then((startedAt) => {
        // A newer switch replaced this one's transition; nothing left to play.
        if (id !== switchId) return
        sweep.currentTime = startedAt === undefined ? 0 : Math.max(0, wallClock() - startedAt)
        sweep.play()
      })
      return undefined
    },
    () => undefined
  )
}

function grow(): Animation {
  // Sweeps in from the left edge. The tab bar and a document view are both as wide as
  // the window and start at its left edge, so the two edges line up.
  const style = getComputedStyle(document.documentElement)
  return document.documentElement.animate(
    { clipPath: ['inset(0 100% 0 0)', 'inset(0 0 0 0)'] },
    {
      duration: parseFloat(style.getPropertyValue('--duration-theme')),
      easing: style.getPropertyValue('--ease-ui').trim(),
      pseudoElement: '::view-transition-new(root)'
    }
  )
}
