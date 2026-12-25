import { app, dialog, ipcMain } from 'electron'
import type { WebContents } from 'electron'
import { join, resolve } from 'path'
import type { Bookmark } from '../shared/bookmark'
import { normalizeCover, type Cover } from '../shared/cover'
import type { FolderSearch, FolderSearchUpdate } from '../shared/folder'
import { isHighlightColor, normalizeNewHighlight, type Highlight } from '../shared/highlight'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'
import type { RecentEntry } from '../shared/recent-files'
import { Bookmarks } from './bookmarks'
import { Covers } from './covers'
import { readPages } from './document-reader'
import {
  broadcast,
  docWindows,
  documentViews,
  HTML_EXT,
  navigation,
  openDocs,
  PAGE_EXT,
  PDF_EXT,
  senderDoc
} from './docs'
import { listFolder } from './folder-listing'
import { searchDocuments, searchFolder } from './folder-search'
import { FolderWatch } from './folder-watch'
import { Highlights } from './highlights'
import { pdfPageLabels, filePasswords } from './pdf-file'
import { ReadingPositions } from './reading-positions'
import { RecentFiles } from './recent-files'

// What the reader has saved: recent files, bookmarks, highlights and reading positions,
// plus the folder sidebar's listing and search.

export let readingPositions: ReadingPositions
let recentFiles: RecentFiles
let covers: Covers
export let bookmarks: Bookmarks
/** Latest folder search per document; each keystroke stops the walk before it. */
const folderSearches = new Map<number, number>()
/** The folders each document's sidebar shows, watched for changes. */
const folderWatches = new Map<number, FolderWatch>()
export let highlights: Highlights

/**
 * The spot a bookmark in this document would mark: where the reader is, or the top
 * of `page` (a PDF page right-clicked, such as the other page of a spread).
 */
function bookmarkSpot(path: string, page?: unknown): ReadingPosition {
  const position = readingPositions.get(path) ?? { zoom: 1, scrollTop: 0, scrollLeft: 0 }
  if (!position.page || !Number.isSafeInteger(page) || (page as number) < 1) return position
  if (page === position.page) return position
  return { zoom: position.zoom, scrollTop: 0, scrollLeft: 0, page: page as number }
}

/**
 * Whether `page`, or else the spot the reader is at, has a bookmark. In a PDF spread
 * the reader is at both pages on screen, so either one counts.
 */
function bookmarkOnScreen(doc: WebContents, path: string, page?: unknown): Bookmark | undefined {
  const own = bookmarks.at(path, bookmarkSpot(path, page))
  const reading = readingPositions.get(path)?.page
  if (own || page !== undefined || !reading || !documentViews.get(doc.id)?.pdfSpread) return own
  // The spread's left page is the odd one (PdfView's `start`).
  const partner = reading % 2 === 1 ? reading + 1 : reading - 1
  return bookmarks.at(path, bookmarkSpot(path, partner))
}

export function bookmarkHere(doc: WebContents, page?: number): boolean {
  const path = openDocs.get(doc.id)
  return Boolean(path && bookmarkOnScreen(doc, path, page))
}

/** Open the saved lists; called once, when the app is ready. */
export function openLibrary(userData: string): void {
  recentFiles = new RecentFiles(join(userData, 'recent.json'))
  covers = new Covers(join(userData, 'covers'), () => recentFiles.paths())
  highlights = new Highlights(join(userData, 'highlights.json'))
  bookmarks = new Bookmarks(join(userData, 'bookmarks.json'))
  readingPositions = new ReadingPositions(join(userData, 'reading-positions.json'))
}

/** A document renderer is gone: drop what was kept for it. */
export function forgetDoc(id: number): void {
  bookmarkHereSent.delete(id)
  folderSearches.delete(id)
  folderWatches.get(id)?.close()
  folderWatches.delete(id)
}

/** Last "bookmarked here" each document was told, so a scroll sends only changes. */
const bookmarkHereSent = new Map<number, boolean>()
export function syncBookmarkHere(doc: WebContents): void {
  const here = bookmarkHere(doc)
  if (bookmarkHereSent.get(doc.id) === here) return
  bookmarkHereSent.set(doc.id, here)
  doc.send('bookmark:here', here)
}

function bookmarksChanged(): void {
  broadcast('bookmarks:updated', bookmarks.list())
  for (const doc of docWindows.keys()) syncBookmarkHere(doc)
}

export function listRecent(): RecentEntry[] {
  return recentFiles.list().map((entry) => {
    const position = readingPositions.get(entry.path)
    return position?.end
      ? { ...entry, place: { at: position.page ?? position.scrollTop, end: position.end } }
      : entry
  })
}

/** Keep what the home screen shows of a file, unless the file is protected by a password. */
export async function saveCover(path: string, cover: Cover): Promise<void> {
  if (filePasswords.has(path)) return
  if (await covers.save(path, cover)) broadcast('recent:updated', listRecent())
}

export function addRecent(filePath: string): void {
  recentFiles.add(filePath)
  void covers.tidy()
  app.addRecentDocument(filePath)
  broadcast('recent:updated', listRecent())
}

export function removeRecent(filePath: string): void {
  recentFiles.remove(filePath)
  void covers.tidy()
  broadcast('recent:updated', listRecent())
}

export function setRecentPinned(filePath: string, pinned: boolean): void {
  recentFiles.setPinned(filePath, pinned)
  void covers.tidy()
  broadcast('recent:updated', listRecent())
}

export function registerLibraryIpc(): void {
  ipcMain.on('reading:save', (e, path: string, value: unknown) => {
    const doc = senderDoc(e)
    if (typeof path !== 'string' || !doc || openDocs.get(doc.id) !== path || HTML_EXT.test(path))
      return
    const position = normalizeReadingPosition(value)
    if (position && Boolean(position.page) === PDF_EXT.test(path)) {
      readingPositions.set(path, position)
      navigation.get(doc.id)?.updatePosition(path, position)
      syncBookmarkHere(doc)
    }
  })

  ipcMain.handle('folder:pick', async (e) => {
    const doc = senderDoc(e)
    const win = doc && docWindows.get(doc)
    if (!win) return null
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openDirectory']
    })
    return canceled || !filePaths[0] ? null : resolve(filePaths[0])
  })
  ipcMain.handle('folder:list', async (_e, dir: unknown, sort: unknown) => {
    if (typeof dir !== 'string') return []
    try {
      return await listFolder(resolve(dir), sort === 'date' ? 'date' : 'name')
    } catch {
      return null // gone or unreadable: the sidebar tells the reader
    }
  })
  // The folders on screen, the root first; none to stop. Replaces the ones before.
  ipcMain.handle('folder:watch', (e, dirs: unknown, sort: unknown) => {
    const doc = senderDoc(e)
    if (!doc || !Array.isArray(dirs) || !dirs.every((dir) => typeof dir === 'string')) return false
    let watch = folderWatches.get(doc.id)
    if (!watch) {
      watch = new FolderWatch((change) => doc.send('folder:changed', change))
      folderWatches.set(doc.id, watch)
    }
    return watch.show(
      dirs.map((dir) => resolve(dir)),
      sort === 'date' ? 'date' : 'name'
    )
  })
  // Back from another program, where the reader may have changed the folder.
  app.on('browser-window-focus', (_e, win) => {
    for (const [doc, owner] of docWindows) if (owner === win) folderWatches.get(doc.id)?.recheck()
  })
  ipcMain.handle(
    'folder:search',
    async (e, dir: unknown, query: unknown): Promise<FolderSearch> => {
      if (typeof dir !== 'string' || typeof query !== 'string')
        return { matches: [], reading: false }
      const id = e.sender.id
      const run = (folderSearches.get(id) ?? 0) + 1
      folderSearches.set(id, run)
      const isCurrent = (): boolean => folderSearches.get(id) === run
      const root = resolve(dir)
      const { matches, documents } = await searchFolder(root, query, isCurrent)
      if (!documents.length || !isCurrent()) return { matches, reading: false }
      const update = (fields: Partial<FolderSearchUpdate>): void => {
        if (isCurrent() && !e.sender.isDestroyed())
          e.sender.send('folder:search-update', { dir, query, ...fields })
      }
      // After this reply: the page adds what follows to it.
      setImmediate(() => {
        void searchDocuments(root, documents, query, readPages, isCurrent, (match) =>
          update({ match })
        ).then(() => update({ done: true }))
      })
      return { matches, reading: true }
    }
  )
  const listHighlights = (path: string): Highlight[] => {
    const labels = pdfPageLabels.get(path)
    return highlights
      .list(path)
      .map((item) => ({ ...item, pageLabel: labels?.[(item.page ?? 0) - 1] || undefined }))
  }
  const sendHighlights = (path: string): void =>
    broadcast('highlights:updated', { path, list: listHighlights(path) })
  ipcMain.on('pdf:page-labels', (e, path: unknown, labels: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof path !== 'string' || openDocs.get(doc.id) !== path) return
    const names =
      Array.isArray(labels) && labels.every((label) => typeof label === 'string') ? labels : []
    const had = pdfPageLabels.delete(path)
    if (names.length) pdfPageLabels.set(path, names)
    if (bookmarks.setPageLabels(path, names)) bookmarksChanged()
    if ((had || names.length) && highlights.list(path).length) sendHighlights(path)
  })
  ipcMain.handle('highlights:list', (_e, path: unknown) =>
    typeof path === 'string' ? listHighlights(path) : []
  )
  ipcMain.handle('highlights:add', (e, value: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    const fields = normalizeNewHighlight(value)
    if (!path || !fields || (HTML_EXT.test(path) && !PAGE_EXT.test(path))) return
    if (PDF_EXT.test(path) !== (fields.page !== undefined)) return
    highlights.add(path, fields)
    sendHighlights(path)
  })
  ipcMain.handle('highlights:color', (e, id: unknown, color: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    if (!path || typeof id !== 'string' || !isHighlightColor(color)) return
    highlights.setColor(path, id, color)
    sendHighlights(path)
  })
  ipcMain.handle('highlights:remove', (e, id: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    if (!path || typeof id !== 'string') return
    highlights.remove(path, id)
    sendHighlights(path)
  })
  ipcMain.handle('bookmarks:list', () => bookmarks.list())
  // Ctrl+D, the toolbar button and the context menu: bookmark this spot, or remove the
  // bookmark already here.
  ipcMain.handle('bookmarks:toggle', (e, label: unknown, page: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    // Images and media keep no reading position, so there is nothing to come back to.
    if (!path || (HTML_EXT.test(path) && !PAGE_EXT.test(path))) return false
    if (documentViews.get(doc.id)?.settingsOpen) return false
    const position = bookmarkSpot(path, page)
    // The toolbar shows filled for either page of a spread; pressing it removes that one.
    const existing = bookmarkOnScreen(doc, path, page)
    const pageLabel = pdfPageLabels.get(path)?.[(position.page ?? 0) - 1]
    // The section name belongs to where the reader is, not to another page.
    const elsewhere = position.page !== readingPositions.get(path)?.page
    if (existing) bookmarks.remove(existing.id)
    else
      bookmarks.add(path, position, !elsewhere && typeof label === 'string' ? label : '', pageLabel)
    bookmarksChanged()
    return existing ? 'removed' : 'added'
  })
  ipcMain.handle('bookmarks:remove', (e, id: unknown) => {
    if (!senderDoc(e) || typeof id !== 'string') return
    bookmarks.remove(id)
    bookmarksChanged()
  })
  ipcMain.handle('bookmarks:here', (e) => {
    const doc = senderDoc(e)
    if (!doc) return false
    const here = bookmarkHere(doc)
    // What the page now knows; later changes go out from here.
    bookmarkHereSent.set(doc.id, here)
    return here
  })
  ipcMain.handle('bookmarks:open', async (e, id: unknown) => {
    const doc = senderDoc(e)
    const bookmark = typeof id === 'string' ? bookmarks.get(id) : undefined
    if (!doc || !bookmark) return
    // Opening restores the saved reading position, so the bookmark becomes it first.
    readingPositions.set(bookmark.path, bookmark.position)
    await navigation.get(doc.id)?.open(bookmark.path, undefined, bookmark.position)
  })
  ipcMain.handle('recent:list', () => listRecent())
  ipcMain.handle('recent:open', (e, p: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof p !== 'string') return
    return navigation.get(doc.id)?.open(resolve(p))
  })
  ipcMain.handle('recent:remove', (e, path: unknown) => {
    if (senderDoc(e) && typeof path === 'string') removeRecent(path)
  })
  ipcMain.handle('recent:set-pinned', (e, path: unknown, pinned: unknown) => {
    if (
      !senderDoc(e) ||
      typeof path !== 'string' ||
      typeof pinned !== 'boolean' ||
      !listRecent().some((entry) => entry.path === path)
    )
      return
    setRecentPinned(path, pinned)
  })
  ipcMain.handle('recent:clear', () => {
    recentFiles.clear()
    void covers.tidy()
    broadcast('recent:updated', listRecent())
  })
  ipcMain.handle('covers:list', () => covers.read(listRecent().map((entry) => entry.path)))
  ipcMain.handle('covers:wanted', async (e, path: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof path !== 'string' || openDocs.get(doc.id) !== path) return false
    if (!filePasswords.has(path)) return !(await covers.has(path))
    // It may have had no password when its cover was made.
    void covers.remove(path)
    return false
  })
  ipcMain.on('covers:save', (e, path: unknown, value: unknown) => {
    const doc = senderDoc(e)
    const cover = normalizeCover(value)
    if (doc && cover && typeof path === 'string' && openDocs.get(doc.id) === path)
      void saveCover(path, cover)
  })
}
