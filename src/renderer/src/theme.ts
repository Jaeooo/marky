import type { ThemeState } from '../../preload'

/** Height of the Windows tab bar above a document view (TabBar.tsx h-10). */
const TAB_BAR_HEIGHT = 40

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 * A light/dark change spreads as a circle from the window's center. Resolves once the
 * new theme is on screen (the circle has started).
 */
export function applyRootTheme(state: ThemeState): Promise<void> {
  const root = document.documentElement
  const flip = root.classList.contains('dark') !== state.dark
  const apply = (): void => {
    if (flip) {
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

  // No circle for the first theme of a page, or when motion is reduced.
  const firstPaint = root.dataset.themed === undefined
  root.dataset.themed = ''
  if (
    !flip ||
    firstPaint ||
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply()
    return Promise.resolve()
  }

  const transition = document.startViewTransition(apply)
  return transition.ready.then(
    () => {
      // The circle grows from the window's center. The tab bar is the window's own page
      // and spans the whole window; a document view starts below it. Both use the same
      // window point, so the two views draw one circle.
      const offset = window.marky.tabbed && !window.marky.isTabBar ? TAB_BAR_HEIGHT : 0
      const windowHeight = window.innerHeight + offset
      const x = window.innerWidth / 2
      const y = windowHeight / 2 - offset
      const radius = Math.hypot(x, windowHeight / 2)
      const style = getComputedStyle(root)
      root.animate(
        {
          clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`]
        },
        {
          duration: parseFloat(style.getPropertyValue('--duration-theme')),
          easing: style.getPropertyValue('--ease-ui').trim(),
          pseudoElement: '::view-transition-new(root)'
        }
      )
    },
    () => undefined
  )
}
