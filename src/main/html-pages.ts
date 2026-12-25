import type { WebContents } from 'electron'
import { firstLines, normalizeCover } from '../shared/cover'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'
import { CONVERT_EXT } from './document-links'
import { documentViews, navigation, openDocs, PAGE_EXT } from './docs'
import { readingPositions, saveCover, syncBookmarkHere } from './library'

/**
 * Pages in the webview run no script of their own, so main keeps their reading position:
 * it restores the saved scroll once a page loads, then reads the scroll once a second
 * from an isolated world (which works with the page's JavaScript off).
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

const GUEST_SCROLL_POLL_MS = 1000

export function followGuestScroll(doc: WebContents, guest: WebContents): void {
  const id = doc.id
  guests.set(id, guest)
  const run = (code: string): Promise<unknown> =>
    guest.executeJavaScriptInIsolatedWorld(GUEST_WORLD_ID, [{ code }])
  let last = ''
  let timer: ReturnType<typeof setInterval> | undefined
  const poll = async (): Promise<void> => {
    const path = openDocs.get(id)
    if (!path || !PAGE_EXT.test(path) || guest.isDestroyed() || doc.isDestroyed()) return
    const value = await run(
      '(({ scrollTop = 0, scrollLeft = 0, scrollHeight = 0, clientHeight = 0 }) => [scrollTop, scrollLeft, scrollHeight - clientHeight])(document.scrollingElement ?? {})'
    ).catch(() => null)
    if (!Array.isArray(value) || openDocs.get(id) !== path) return
    const key = value.join(',')
    if (key === last) return
    last = key
    const position = normalizeReadingPosition({
      zoom: documentViews.get(id)?.zoom ?? 1,
      scrollTop: value[0],
      scrollLeft: value[1],
      end: value[2] > 0 ? value[2] : undefined
    })
    if (!position) return
    readingPositions.set(path, position)
    navigation.get(id)?.updatePosition(path, position)
    syncBookmarkHere(doc)
  }
  const cover = async (): Promise<void> => {
    const path = openDocs.get(id)
    if (!path || !PAGE_EXT.test(path)) return
    const lines = normalizeCover(await run(`(${firstLines})(document)`).catch(() => null))
    if (lines && openDocs.get(id) === path) void saveCover(path, lines)
  }
  guest.on('did-finish-load', () => {
    void cover()
    const position = guestRestores.get(id)
    guestRestores.delete(id)
    const restored = position
      ? run(`document.scrollingElement?.scrollTo(${position.scrollLeft}, ${position.scrollTop})`)
      : Promise.resolve()
    // Polling starts after the restore, so it never saves the page's first scroll of 0.
    void restored
      .catch(() => undefined)
      .then(() => {
        clearInterval(timer)
        timer = setInterval(() => void poll(), GUEST_SCROLL_POLL_MS)
      })
  })
  guest.once('destroyed', () => {
    clearInterval(timer)
    if (guests.get(id) === guest) guests.delete(id)
  })
}

/** Isolated world main uses to read a page's scroll; any id but 0 (the page's own). */
const GUEST_WORLD_ID = 1001

export function forgetGuest(id: number): void {
  guestRestores.delete(id)
}
