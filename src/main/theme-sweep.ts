import { BrowserWindow, WebContentsView, systemPreferences } from 'electron'
import type { WebContents } from 'electron'

/**
 * Windows theme change, animated once for the whole window.
 *
 * The tab bar and the document are separate renderers that draw on their own
 * schedules, so two animations, one in each, never line up on screen. Instead the
 * window's old look is captured (tab bar page and active document), shown in one
 * overlay view on top, the theme switches underneath, and the overlay sweeps away
 * from the left. One element in one view uncovers both, so they change together.
 */

/** Tab bar height (TabBar.tsx h-10); the document view starts below it. */
const TAB_BAR_HEIGHT = 40
/** Keep in step with --duration-theme and --ease-ui in tokens.css. */
const DURATION_MS = 400
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'
/** How long to wait for a renderer to draw the new theme before uncovering anyway. */
const PAINT_TIMEOUT_MS = 1000

const OVERLAY_HTML = `<!doctype html><html><body style="margin:0;overflow:hidden;background:transparent">
<div id="w" style="position:fixed;inset:0">
<img id="a" style="position:absolute;left:0;top:0;width:100vw;height:100vh">
<img id="b" style="position:absolute;left:0;top:${TAB_BAR_HEIGHT}px;width:100vw;height:calc(100vh - ${TAB_BAR_HEIGHT}px)">
</div>
<script>
const w = document.getElementById('w'), a = document.getElementById('a'), b = document.getElementById('b')
window.show = async (bar, doc) => {
  w.getAnimations().forEach((x) => x.cancel())
  a.src = bar
  b.src = doc
  await Promise.all([a.decode(), b.decode()])
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  return true
}
window.sweep = (duration, easing) =>
  w.animate({ clipPath: ['inset(0 0 0 0)', 'inset(0 0 0 100%)'] }, { duration, easing, fill: 'forwards' })
    .finished.then(() => true)
</script></body></html>`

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
    const [bar, page] = await Promise.all([win.webContents.capturePage(), doc.capturePage()])
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: 0, width, height })
    win.contentView.addChildView(view)
    await view.webContents.executeJavaScript(
      `show(${JSON.stringify(bar.toDataURL())}, ${JSON.stringify(page.toDataURL())})`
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
        await view.webContents.executeJavaScript(`sweep(${DURATION_MS}, ${JSON.stringify(EASING)})`)
    } catch {
      /* the window closed mid-sweep */
    } finally {
      finish()
    }
  }
}
