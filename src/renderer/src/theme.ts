import type { ThemeState } from '../../preload'

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 * The switch is instant, with no animation: an animated switch has to draw the new
 * theme before it can start, so on a long document it started late. Resolves once the
 * new theme has been drawn.
 */
export function applyRootTheme(state: ThemeState): Promise<void> {
  const root = document.documentElement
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
  // The second frame callback runs once the frame with the new colors is drawn.
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  )
}
