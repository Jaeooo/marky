import { ipcMain, type WebContents } from 'electron'
import { firstLines, normalizeCover } from '../shared/cover'
import { PAGE_CALLS, type PageCalls, type PageHeading, type PageState } from '../shared/page'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'
import pageScript from '../renderer/src/html/page-script?script'
import { CONVERT_EXT } from './document-links'
import { documentViews, navigation, openDocs, PAGE_EXT, senderDoc } from './docs'
import { readingPositions, saveCover, syncBookmarkHere } from './library'

/**
 * Pages in the webview run no script of their own, so main keeps their reading position:
 * it restores the saved scroll once a page loads, then reads the scroll twice a second
 * from an isolated world (which works with the page's JavaScript off). The script for
 * its outline and highlights is there too: renderer/src/html/page-script.ts.
 */
export const guestRestores = new Map<number, ReadingPosition>()
/** Each document's webview guest, for reloading a page that changed on disk. */
const guests = new Map<number, WebContents>()

/** A page changed on disk: show the new version where the reader was. */
export function reloadPage(doc: WebContents, path: string): void {
  if (doc.isDestroyed() || openDocs.get(doc.id) !== path) return
  const position = readingPositions.get(path)
  if (CONVERT_EXT.test(path)) {
    // A converted file gets a new page (and webview); opening it again restores the spot.
    void navigation.get(doc.id)?.open(path)
    return
  }
  const guest = guests.get(doc.id)
  if (!guest || guest.isDestroyed()) return
  if (position) guestRestores.set(doc.id, position)
  guest.reload()
}
/** The page a document shows in its webview: an HTML page, Office file or e-book. */
export function pageOf(doc: WebContents): WebContents | undefined {
  const guest = guests.get(doc.id)
  return guest && !guest.isDestroyed() && PAGE_EXT.test(openDocs.get(doc.id) ?? '')
    ? guest
    : undefined
}

const GUEST_SCROLL_POLL_MS = 500

const run = (guest: WebContents, code: string): Promise<unknown> =>
  guest.executeJavaScriptInIsolatedWorld(GUEST_WORLD_ID, [{ code }])

/** The marks of renderer/src/highlights/highlights.css. Not on paper, as for other documents. */
const HIGHLIGHT_CSS = `@media screen { ${[
  ['yellow', '250 204 21'],
  ['green', '74 222 128'],
  ['blue', '96 165 250'],
  ['pink', '244 114 182']
]
  .map(
    ([color, rgb]) => `::highlight(muni-highlight-${color}) { background-color: rgb(${rgb} / 40%) }`
  )
  .join(' ')} }`

export function registerPageIpc(): void {
  ipcMain.handle('page:call', async (e, call: unknown, value: unknown) => {
    const doc = senderDoc(e)
    const guest = doc && pageOf(doc)
    if (!guest || !PAGE_CALLS.includes(call as keyof PageCalls)) return null
    return run(guest, `muniPage.calls.${call}(${JSON.stringify(value ?? null)})`).catch(() => null)
  })
}

export function followGuestScroll(doc: WebContents, guest: WebContents): void {
  const id = doc.id
  guests.set(id, guest)
  let last = ''
  let lastHeading: string | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  const poll = async (): Promise<void> => {
    const path = openDocs.get(id)
    if (!path || !PAGE_EXT.test(path) || guest.isDestroyed() || doc.isDestroyed()) return
    const state = (await run(guest, 'muniPage.state()').catch(() => null)) as PageState | null
    if (!state || openDocs.get(id) !== path || doc.isDestroyed()) return
    if (state.heading !== lastHeading) {
      lastHeading = state.heading
      doc.send('page:heading', path, lastHeading)
    }
    const key = [state.scrollTop, state.scrollLeft, state.end].join(',')
    if (key === last) return
    last = key
    const position = normalizeReadingPosition({
      zoom: documentViews.get(id)?.zoom ?? 1,
      scrollTop: state.scrollTop,
      scrollLeft: state.scrollLeft,
      end: state.end > 0 ? state.end : undefined
    })
    if (!position) return
    readingPositions.set(path, position)
    navigation.get(id)?.updatePosition(path, position)
    syncBookmarkHere(doc)
  }
  const cover = async (): Promise<void> => {
    const path = openDocs.get(id)
    if (!path || !PAGE_EXT.test(path)) return
    const lines = normalizeCover(await run(guest, `(${firstLines})(document)`).catch(() => null))
    if (lines && openDocs.get(id) === path) void saveCover(path, lines)
  }
  guest.on('did-finish-load', () => {
    void cover()
    const position = guestRestores.get(id)
    guestRestores.delete(id)
    const start = async (): Promise<void> => {
      if (position)
        await run(
          guest,
          `document.scrollingElement?.scrollTo(${position.scrollLeft}, ${position.scrollTop})`
        )
      const path = openDocs.get(id)
      if (!path || !PAGE_EXT.test(path) || doc.isDestroyed()) return
      await guest.insertCSS(HIGHLIGHT_CSS)
      const headings = (await run(guest, `${pageScript}\nmuniPage.headings`)) as PageHeading[]
      if (openDocs.get(id) !== path || doc.isDestroyed()) return
      lastHeading = null
      doc.send('page:ready', { path, headings })
    }
    // Polling starts after the restore, so it never saves the page's first scroll of 0.
    void start()
      .catch(() => undefined)
      .then(() => {
        clearInterval(timer)
        void poll()
        timer = setInterval(() => void poll(), GUEST_SCROLL_POLL_MS)
      })
  })
  guest.once('destroyed', () => {
    clearInterval(timer)
    if (guests.get(id) === guest) guests.delete(id)
  })
}

/** Isolated world of main's own scripts in a page; any id but 0 (the page's own). */
const GUEST_WORLD_ID = 1001

export function forgetGuest(id: number): void {
  guestRestores.delete(id)
}
