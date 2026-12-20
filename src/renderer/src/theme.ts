import type { ThemeState } from '../../preload'

/** Height of the Windows tab bar above a document view (TabBar.tsx h-10). */
const TAB_BAR_HEIGHT = 40

let switchId = 0

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 *
 * A light/dark change is a wipe: a circle in the new background color grows from the
 * window's center, the theme switches under it, and it fades away. The circle is a
 * scaled element, so the compositor runs it at once; restyling the page for the new
 * theme is slow on a long document and happens while the circle covers it.
 * The circle fades once this page has drawn the new theme under it and `reveal` has
 * resolved: the Windows tab bar passes one that waits for the document below, so the
 * two uncover together. Resolves when the new theme has been drawn.
 */
export function applyRootTheme(state: ThemeState, reveal?: Promise<void>): Promise<void> {
  const root = document.documentElement
  const id = ++switchId
  const flip = root.classList.contains('dark') !== state.dark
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

  document.querySelector('.theme-wipe')?.remove()
  // No wipe for a page's first theme, a hidden tab (no frames run there), or reduced motion.
  const firstPaint = root.dataset.themed === undefined
  root.dataset.themed = ''
  if (
    !flip ||
    firstPaint ||
    document.hidden ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply()
    return afterDraw()
  }

  // Centered on the window's center: the tab bar is the window's own page and spans the
  // whole window, a document view starts below it, so both draw one circle.
  const offset = window.marky.tabbed && !window.marky.isTabBar ? TAB_BAR_HEIGHT : 0
  const windowHeight = window.innerHeight + offset
  const x = window.innerWidth / 2
  const y = windowHeight / 2 - offset
  const radius = Math.ceil(Math.hypot(x, windowHeight / 2))
  const style = getComputedStyle(root)
  const duration = parseFloat(style.getPropertyValue('--duration-theme'))
  const fade = parseFloat(style.getPropertyValue('--duration-ui'))
  const easing = style.getPropertyValue('--ease-ui').trim()

  const wipe = document.createElement('div')
  // The tab bar is all chrome color; a document is mostly canvas.
  wipe.className = `theme-wipe ${window.marky.isTabBar ? 'bg-chrome' : 'bg-canvas'} ${state.dark ? 'dark' : 'light'}`
  Object.assign(wipe.style, {
    left: `${x - radius}px`,
    top: `${y - radius}px`,
    width: `${radius * 2}px`,
    height: `${radius * 2}px`
  })
  document.body.append(wipe)
  const grow = wipe.animate(
    { transform: ['scale(0)', 'scale(1)'] },
    { duration, easing, fill: 'forwards' }
  )
  const drawn = grow.finished.then(() => {
    if (id !== switchId) return
    apply()
    return afterDraw()
  })
  void Promise.all([drawn, reveal]).then(() => {
    if (id !== switchId) return
    void wipe
      .animate({ opacity: [1, 0] }, { duration: fade, easing, fill: 'forwards' })
      .finished.then(
        () => wipe.remove(),
        () => wipe.remove()
      )
  })
  return drawn
}

/** Resolves once the frame with the latest change has been drawn. */
function afterDraw(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  )
}
