import { BrowserWindow } from 'electron'
import type { WebContents } from 'electron'
import type { FSWatcher } from 'chokidar'
import type { DocumentViewState } from '../shared/context-menu'
import { CONVERT_EXT, MEDIA_EXT } from './document-links'
import type { DocumentNavigation } from './document-navigation'
import { activeTab, tabbedWindows } from './tabs'

// The document renderers and what main knows about each one. The modules that open,
// watch, list and lay out documents all read it from here.

/** Windows draws its own title bar, with one document renderer per tab. */
export const TABBED = process.platform === 'win32'

export const PDF_EXT = /\.pdf$/i
// Media and converted documents share the HTML path: images get Marky's image viewer, audio
// and video Chromium's players, office files and e-books a generated page in the webview.
export const HTML_EXT = {
  test: (path: string): boolean =>
    /\.html?$/i.test(path) || MEDIA_EXT.test(path) || CONVERT_EXT.test(path)
}

/** HTML pages, office files and e-books: they scroll in the webview and keep a reading position. */
export const PAGE_EXT = {
  test: (path: string): boolean => /\.html?$/i.test(path) || CONVERT_EXT.test(path)
}

/** Session partition the sandboxed HTML <webview> renders under. Not
 * "persist:"-prefixed, so it's in-memory only and gone when the app quits —
 * opened HTML files get no cookies/storage that outlive the window. */
export const HTML_VIEW_PARTITION = 'html-viewer'

/**
 * Every document renderer and the window it sits in: the window's own page on
 * macOS, each tab's view on Windows. Per-document state below is keyed by the
 * renderer's WebContents id.
 */
export const docWindows = new Map<WebContents, BrowserWindow>()

/** One markdown/text/PDF file watcher per document renderer. */
export const watchers = new Map<number, FSWatcher>()
/** The open document path, owned by main, for each document renderer. */
export const openDocs = new Map<number, string>()
export const documentViews = new Map<number, DocumentViewState>()
export const navigation = new Map<number, DocumentNavigation>()

/**
 * Document renderers that have registered their IPC listeners, and files
 * waiting for that to happen. `send` drops messages that arrive before the
 * renderer is listening, which is why a cold-start open used to land on the
 * home screen until the file was opened a second time.
 */
export const readyDocs = new Set<number>()
export const pendingFiles = new Map<number, string>()
export const pendingSettings = new Set<number>()
/** Tabs made to hold the settings page; closing the page closes the tab. */
export const settingsTabs = new Set<number>()

/** The document renderer a window shows: its own page, or its active tab. */
export function activeDoc(win: BrowserWindow | null | undefined): WebContents | undefined {
  if (!win || win.isDestroyed()) return undefined
  const tab = activeTab(win)
  if (tab) return tab
  return docWindows.has(win.webContents) ? win.webContents : undefined
}

export function focusedDoc(): WebContents | undefined {
  return activeDoc(BrowserWindow.getFocusedWindow())
}

export function broadcast(channel: string, payload: unknown): void {
  for (const doc of docWindows.keys()) doc.send(channel, payload)
  // Windows' tab bars follow the theme and language too.
  for (const win of tabbedWindows()) win.webContents.send(channel, payload)
}

/** The document renderer behind an IPC message, if it came from one (not a tab bar or an HTML guest). */
export function senderDoc(e: { sender: WebContents }): WebContents | undefined {
  return docWindows.has(e.sender) ? e.sender : undefined
}
