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

/** A file that waits for its password has no page; the one before it must not stand in. */
export const forgetPage = (doc: WebContents): boolean => guests.delete(doc.id)

/** The path of the page each document shows, once it is there to be scrolled. */
const shown = new Map<number, string>()

const scrollTo = (
  guest: WebContents,
  { scrollLeft, scrollTop }: ReadingPosition
): Promise<unknown> =>
  run(guest, `document.scrollingElement?.scrollTo(${scrollLeft}, ${scrollTop})`)

/** Goes to a place in the page already open; false: it is not on screen. */
export async function goInPage(
  doc: WebContents,
  path: string,
  position: ReadingPosition
): Promise<boolean> {
  const guest = pageOf(doc)
  if (!guest || openDocs.get(doc.id) !== path || shown.get(doc.id) !== path) return false
  return scrollTo(guest, position).then(
    () => true,
    () => false
  )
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

const placeIn = (doc: WebContents, state: PageState): ReadingPosition | null =>
  normalizeReadingPosition({
    zoom: documentViews.get(doc.id)?.zoom ?? 1,
    scrollTop: state.scrollTop,
    scrollLeft: state.scrollLeft,
    end: state.end > 0 ? state.end : undefined
  })

const stateOf = (guest: WebContents): Promise<PageState | null> =>
  run(guest, 'muniPage.state()').catch(() => null) as Promise<PageState | null>

/** Before the reader goes elsewhere in the page: back returns to this place. */
async function leavePlace(doc: WebContents, guest: WebContents): Promise<void> {
  const path = openDocs.get(doc.id)
  const state = await stateOf(guest)
  const position = state && placeIn(doc, state)
  if (path && position) navigation.get(doc.id)?.jump(path, position)
}

/** Goes where a link to a place in the page leads. */
export function followInPage(doc: WebContents, guest: WebContents, hash: string): void {
  void leavePlace(doc, guest)
    .then(() => run(guest, `muniPage.follow(${JSON.stringify(hash)})`))
    .catch(() => undefined)
}

export function registerPageIpc(): void {
  ipcMain.handle('page:call', async (e, call: unknown, value: unknown) => {
    const doc = senderDoc(e)
    const guest = doc && pageOf(doc)
    if (!doc || !guest || !PAGE_CALLS.includes(call as keyof PageCalls)) return null
    if (call === 'goTo') await leavePlace(doc, guest)
    return run(guest, `muniPage.calls.${call}(${JSON.stringify(value ?? null)})`).catch(() => null)
  })
}

export function followGuestScroll(doc: WebContents, guest: WebContents): void {
  const id = doc.id
  guests.set(id, guest)
  let last = ''
  let lastHeading: string | null = null
  let lastPosition: ReadingPosition | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  const poll = async (): Promise<void> => {
    const path = openDocs.get(id)
    if (!path || !PAGE_EXT.test(path) || guest.isDestroyed() || doc.isDestroyed()) return
    const state = await stateOf(guest)
    if (!state || openDocs.get(id) !== path || doc.isDestroyed()) return
    if (state.heading !== lastHeading) {
      lastHeading = state.heading
      doc.send('page:heading', path, lastHeading)
    }
    const key = [state.scrollTop, state.scrollLeft, state.end].join(',')
    if (key === last) return
    last = key
    const position = placeIn(doc, state)
    if (!position) return
    lastPosition = position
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
  // A link inside the page.
  guest.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    const path = openDocs.get(id)
    if (!isMainFrame || !path || shown.get(id) !== path) return
    const { hash } = new URL(url)
    // Between the chapters of an e-book only the script in the page knows the way.
    if (hash.startsWith('#muni-chapter-')) return followInPage(doc, guest, hash)
    // The page has moved by now; the last poll was before that.
    if (lastPosition) navigation.get(id)?.jump(path, lastPosition)
  })
  guest.on('did-finish-load', () => {
    void cover()
    const position = guestRestores.get(id)
    guestRestores.delete(id)
    const start = async (): Promise<void> => {
      if (position) await scrollTo(guest, position)
      const path = openDocs.get(id)
      if (!path || !PAGE_EXT.test(path) || doc.isDestroyed()) return
      await guest.insertCSS(HIGHLIGHT_CSS)
      const headings = (await run(guest, `${pageScript}\nmuniPage.headings`)) as PageHeading[]
      if (openDocs.get(id) !== path || doc.isDestroyed()) return
      lastHeading = null
      shown.set(id, path)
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
  shown.delete(id)
}
