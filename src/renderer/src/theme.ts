import type { ThemeState } from '../../preload'

/** Apply the app theme to the page root; shared by documents and the Windows tab bar. */
export function applyRootTheme(state: ThemeState): void {
  const root = document.documentElement
  root.classList.toggle('dark', state.dark)
  // The clear theme is styled in globals.css off this attribute; the alpha
  // rides along as a custom property so stepping it repaints nothing else.
  root.dataset.clear = state.mode === 'clear' ? 'true' : 'false'
  root.style.setProperty('--app-opacity', String(state.mode === 'clear' ? state.opacity : 1))
}
