import { BrowserWindow, WebContentsView, systemPreferences } from 'electron'
import type { NativeImage, WebContents } from 'electron'
import { TAB_BAR_HEIGHT, tabCover } from './tabs'

/**
 * Windows theme change, animated once for the whole window.
 *
 * The tab bar and the document are separate renderers that draw on their own
 * schedules, so two animations, one in each, never line up on screen. Instead the
 * window's old look is captured (tab bar page and active document), shown in one
 * overlay view on top, the theme switches underneath, and the overlay sweeps away
 * from the left. One element in one view uncovers both, so they change together.
 */

/** Keep in step with --duration-theme and --ease-ui in tokens.css. */
const DURATION_MS = 400
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'
/** How long to wait for a renderer to draw the new theme before uncovering anyway. */
const PAINT_TIMEOUT_MS = 1000

const OVERLAY_HTML = `<!doctype html><html><body style="margin:0;overflow:hidden;background:transparent">
<div id="w" style="position:fixed;inset:0">
<img id="b" style="position:absolute;left:0;bottom:0;width:100vw">
<img id="a" style="position:absolute;left:0;top:0;width:100vw;height:${TAB_BAR_HEIGHT}px">
</div>
<script>
const w = document.getElementById('w'), a = document.getElementById('a'), b = document.getElementById('b')
window.show = async (bar, doc, top, barShows) => {
  w.getAnimations().forEach((x) => x.cancel())
  a.src = bar
  a.hidden = !barShows
  b.src = doc
  b.style.height = 'calc(100vh - ' + top + 'px)'
  await Promise.all([a.decode(), b.decode()])
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  return true
}
window.sweep = (duration, easing) =>
  w.animate({ clipPath: ['inset(0 0 0 0)', 'inset(0 0 0 100%)'] }, { duration, easing, fill: 'forwards' })
    .finished.then(() => true)
</script></body></html>`

/**
 * Longest wait for the overlay to show the picture. Its frames stop when Windows
 * finds the window covered by others; a switch then goes ahead without the sweep
 * instead of waiting for frames that never come.
 */
const SHOW_TIMEOUT_MS = 250

/** Rejects when `promise` takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

/** No see-through pixels (the clear theme has them), judged from every 101st pixel. */
function isOpaque(image: NativeImage): boolean {
  const pixels = image.toBitmap()
  for (let i = 3; i < pixels.length; i += 4 * 101) if (pixels[i] !== 255) return false
  return true
}

const overlays = new Map<number, WebContentsView>()
const sweeping = new Set<number>()
const paintWaiters = new Map<WebContents, () => void>()

/** A renderer reports it has drawn the new theme ('theme:painted'). */
export function notePainted(sender: WebContents): void {
  paintWaiters.get(sender)?.()
}

function waitPainted(contents: WebContents): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      paintWaiters.delete(contents)
      resolve()
    }
    const timer = setTimeout(done, PAINT_TIMEOUT_MS)
    paintWaiters.set(contents, done)
  })
}

/** Kept loaded and detached between changes, so a switch does not wait for a page load. */
function overlayFor(win: BrowserWindow): WebContentsView {
  let view = overlays.get(win.id)
  if (view) return view
  view = new WebContentsView({
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  view.setBackgroundColor('#00000000')
  void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`)
  overlays.set(win.id, view)
  const id = win.id
  win.once('closed', () => {
    overlays.get(id)?.webContents.close()
    overlays.delete(id)
  })
  return view
}

/** Load the overlay ahead of the first theme change. */
export function prepareThemeSweep(win: BrowserWindow): void {
  overlayFor(win)
}

/**
 * Cover one window with a picture of its current look, before the theme is sent.
 * Returns the step that sweeps the picture away once the tab bar and the document
 * have drawn the new theme, or undefined when the window just switches at once: a
 * hidden window, reduced motion, an overlay not loaded yet, or a change that comes
 * while this window is still sweeping (that one is cut short).
 */
export async function coverForTheme(
  win: BrowserWindow,
  doc: WebContents | undefined
): Promise<(() => Promise<void>) | undefined> {
  const view = overlayFor(win)
  if (sweeping.has(win.id)) {
    win.contentView.removeChildView(view)
    return undefined
  }
  if (
    !doc ||
    !win.isVisible() ||
    win.isMinimized() ||
    view.webContents.isLoading() ||
    systemPreferences.getAnimationSettings().prefersReducedMotion
  )
    return undefined

  sweeping.add(win.id)
  const finish = (): void => {
    if (!win.isDestroyed()) {
      win.contentView.removeChildView(view)
      // The overlay took the clicks while it was up; keys go back to the document.
      if (!doc.isDestroyed()) doc.focus()
    }
    sweeping.delete(win.id)
  }
  try {
    const [width, height] = win.getContentSize()
    // Only the tab bar's strip shows; the page below it is transparent. Measured on a
    // 3456×1884 window: PNG for both full captures took ~250ms to encode, this ~26ms.
    // The document capture is opaque, so JPEG loses nothing that matters for 400ms.
    const [bar, page] = await Promise.all([
      win.webContents.capturePage({ x: 0, y: 0, width, height: TAB_BAR_HEIGHT }),
      doc.capturePage()
    ])
    const pageUrl = isOpaque(page)
      ? `data:image/jpeg;base64,${page.toJPEG(92).toString('base64')}`
      : page.toDataURL()
    const { top, barShows } = tabCover(win)
    view.setBounds({ x: 0, y: 0, width, height })
    win.contentView.addChildView(view)
    await within(
      view.webContents.executeJavaScript(
        `show(${JSON.stringify(bar.toDataURL())}, ${JSON.stringify(pageUrl)}, ${top}, ${barShows})`
      ),
      SHOW_TIMEOUT_MS
    )
  } catch {
    finish()
    return undefined
  }
  // Armed before the theme goes out, so no answer is missed.
  const painted = Promise.all([waitPainted(win.webContents), waitPainted(doc)])
  return async () => {
    try {
      await painted
      if (sweeping.has(win.id) && !win.isDestroyed())
        await within(
          view.webContents.executeJavaScript(`sweep(${DURATION_MS}, ${JSON.stringify(EASING)})`),
          DURATION_MS + SHOW_TIMEOUT_MS
        )
    } catch {
      /* the window closed mid-sweep */
    } finally {
      finish()
    }
  }
}
