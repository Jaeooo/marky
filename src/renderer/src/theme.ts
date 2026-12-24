import type { ThemeState } from '../../preload'

/**
 * Apply the app theme to the page root; shared by documents and the Windows tab bar.
 *
 * macOS (one page per window): a light/dark change sweeps the new theme in from the
 * left edge (View Transitions API). Windows: the page switches at once; main covers
 * the whole window with a picture of the old look and sweeps that away, so the tab
 * bar and the document change together (main/theme-sweep.ts).
 *
 * Resolves once the new theme has been drawn; the caller reports 'theme:painted'.
 */
export function applyRootTheme(state: ThemeState): Promise<void> {
  const root = document.documentElement
  const flips = root.classList.contains('dark') !== state.dark
  // Only the light theme has paper tones; white, the default, is the theme as it is.
  const paper = state.dark || state.paper === 'white' ? undefined : state.paper
  const recolors = flips || root.dataset.paper !== paper
  const apply = (): void => {
    if (recolors) {
      // Colors change in one step: no element fades on its own while the rest has switched.
      root.classList.add('theme-switching')
      requestAnimationFrame(() =>
        requestAnimationFrame(() => root.classList.remove('theme-switching'))
      )
    }
    root.classList.toggle('dark', state.dark)
    if (paper) root.dataset.paper = paper
    else delete root.dataset.paper
    // The clear theme is styled in globals.css off this attribute; the alpha
    // rides along as a custom property so stepping it repaints nothing else.
    // Windows tabs are separate views that the window's acrylic can't reach,
    // so the clear theme paints opaque there.
    const clear = state.mode === 'clear' && !window.marky.isTabBar && !window.marky.tabbed
    root.dataset.clear = clear ? 'true' : 'false'
    root.style.setProperty('--app-opacity', String(clear ? state.opacity : 1))
  }

  const release = recolors ? holdTextLayers() : undefined

  // No sweep on Windows (main does it), for a page's first theme, a hidden page (no
  // frames run there), or reduced motion.
  const firstPaint = root.dataset.themed === undefined
  root.dataset.themed = ''
  if (
    window.marky.tabbed ||
    window.marky.isTabBar ||
    !flips ||
    firstPaint ||
    document.hidden ||
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply()
    return afterDraw().then(() => release?.())
  }

  return document
    .startViewTransition(apply)
    .ready.then(sweep, () => undefined)
    .then(() => release?.())
}

/**
 * Take the PDF text layers out of the page while the theme switches, and put them
 * back afterwards, one page per frame, nearest the view first.
 *
 * Measured on a 10-page PDF: its ~8,000 invisible text spans made one theme switch
 * cost ~220ms of style recalc (any change to the root's custom properties walks
 * every inherited style), against ~3ms with the layers out. The spans are
 * transparent, so taking them out changes nothing on screen; putting them back a
 * page at a time keeps each frame short.
 */
function holdTextLayers(): () => void {
  const layers = [...document.querySelectorAll<HTMLElement>('.pdf-text-layer')]
  for (const layer of layers) layer.style.display = 'none'
  return () => {
    const distance = (layer: HTMLElement): number => {
      const rect = (layer.parentElement ?? layer).getBoundingClientRect()
      return rect.bottom < 0 ? -rect.bottom : Math.max(0, rect.top - window.innerHeight)
    }
    const queue = layers.filter((layer) => layer.isConnected).sort((a, b) => distance(a) - distance(b))
    const next = (): void => {
      const layer = queue.shift()
      if (!layer) return
      layer.style.display = ''
      requestAnimationFrame(next)
    }
    next()
  }
}

function sweep(): void {
  const style = getComputedStyle(document.documentElement)
  document.documentElement.animate(
    { clipPath: ['inset(0 100% 0 0)', 'inset(0 0 0 0)'] },
    {
      duration: parseFloat(style.getPropertyValue('--duration-theme')),
      easing: style.getPropertyValue('--ease-ui').trim(),
      pseudoElement: '::view-transition-new(root)'
    }
  )
}

/** Resolves once the frame with the latest change has been drawn. */
function afterDraw(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  )
}
