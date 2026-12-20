import type { ThemeState } from '../../preload'

/** Height of the Windows tab bar above a document view (TabBar.tsx h-10). */
const TAB_BAR_HEIGHT = 40

let switchId = 0

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 *
 * A light/dark change reveals the new theme as a circle growing from the window's
 * center (View Transitions API). The circle can only start once the page has drawn
 * the new theme, so on a long document it starts later.
 *
 * `reveal`: the Windows tab bar waits on it to start its own circle when the document
 * below starts its circle, so the two grow together. Resolves when the circle has
 * started, or the theme is set.
 */
export function applyRootTheme(state: ThemeState, reveal?: Promise<void>): Promise<void> {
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

  // No circle for a page's first theme, a hidden tab (no frames run there), or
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
    return Promise.resolve()
  }

  const start = (): Promise<void> => {
    // A newer switch has come in; it applies its own state.
    if (id !== switchId) return Promise.resolve()
    return document.startViewTransition(apply).ready.then(grow, () => undefined)
  }
  return reveal ? reveal.then(start) : start()
}

function grow(): void {
  // The window's center: the tab bar is the window's own page and spans the whole
  // window, a document view starts below it. Both use the same window point, so the
  // two views draw one circle.
  const offset = window.marky.tabbed && !window.marky.isTabBar ? TAB_BAR_HEIGHT : 0
  const windowHeight = window.innerHeight + offset
  const x = window.innerWidth / 2
  const y = windowHeight / 2 - offset
  const radius = Math.hypot(x, windowHeight / 2)
  const style = getComputedStyle(document.documentElement)
  document.documentElement.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
    {
      duration: parseFloat(style.getPropertyValue('--duration-theme')),
      easing: style.getPropertyValue('--ease-ui').trim(),
      pseudoElement: '::view-transition-new(root)'
    }
  )
}
