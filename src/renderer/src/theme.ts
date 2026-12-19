import type { ThemeState } from '../../preload'

/** Apply the app theme to the page root; shared by documents and the Windows tab bar. */
export function applyRootTheme(state: ThemeState): void {
  const root = document.documentElement
  root.classList.toggle('dark', state.dark)
  // The clear theme is styled in globals.css off this attribute; the alpha
  // rides along as a custom property so stepping it repaints nothing else.
  // Windows tabs are separate views that the window's acrylic can't reach,
  // so the clear theme paints opaque there.
  const clear = state.mode === 'clear' && !window.marky.isTabBar && !window.marky.tabbed
  root.dataset.clear = clear ? 'true' : 'false'
  root.style.setProperty('--app-opacity', String(clear ? state.opacity : 1))
}
