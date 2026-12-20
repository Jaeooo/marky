import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  nativeTheme,
  Menu,
  screen,
  session,
  WebContentsView
} from 'electron'
import type { WebContents, WebPreferences } from 'electron'
import { dirname, join, resolve } from 'path'
import { readdir, readFile, stat } from 'fs/promises'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { pathToFileURL } from 'url'
import { watch, type FSWatcher } from 'chokidar'
import { initUpdater } from './updater'
import { buildMenu } from './menu'
import appIcon from '../../build/icon-win.png?asset'
import { createI18n, resolveAppLanguage } from '../shared/i18n'
import { showDocumentMenu, showRecentMenu } from './context-menu'
import type {
  ContextMenuRequest,
  DocumentViewState,
  HighlightMenuState
} from '../shared/context-menu'
import { DOCUMENT_ZOOM_STEPS } from '../shared/zoom'
import {
  EMPTY_NAVIGATION,
  isNavigationDirection,
  type NavigationDirection,
  type NavigationState
} from '../shared/navigation'
import { DocumentNavigation, type NavigationTarget } from './document-navigation'
import {
  asMarkdown,
  CODE_EXTENSIONS,
  CONVERT_EXT,
  IMAGE_EXT,
  MARKDOWN_EXTENSIONS,
  MEDIA_EXT,
  MEDIA_EXTENSIONS,
  OPEN_EXT,
  OPEN_EXTENSIONS,
  resolveDocumentLink
} from './document-links'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'
import { ReadingPositions } from './reading-positions'
import { isCompletePdf } from './pdf-file'
import { RecentFiles } from './recent-files'
import { registerSettingsResetHandler } from './settings-reset'
import { coverForTheme, notePainted, prepareThemeSweep } from './theme-sweep'
import { Bookmarks } from './bookmarks'
import type { Bookmark } from '../shared/bookmark'
import { Highlights } from './highlights'
import { normalizeNewHighlight } from '../shared/highlight'
import { listFolder } from './folder-listing'
import { searchFolder } from './folder-search'
import { clearConverted, CONVERT_EXTENSIONS } from './convert'
import { convertedPage } from './convert-cache'
import { homeBounds, normalizeSavedWindow, windowBounds, type SavedWindow } from './window-size'
import {
  isDocumentOutputBusy,
  isDocumentOutputWindow,
  outputDocument,
  registerDocumentOutputHandlers
} from './document-output'
import type { DocumentOutputAction } from '../shared/document-output'
import type { RecentEntry } from '../shared/recent-files'
import {
  DEFAULT_SETTINGS,
  THEME_MODES,
  isSettingsPatch,
  normalizeSettings,
  type AppSettings,
  type ClearAppearance,
  type ThemeMode,
  type ThemeState
} from '../shared/settings'

/**
 * UI language for this run (see src/shared/i18n.ts). app.getLocale() is only
 * meaningful once the app is ready, so the real instance is built in
 * initI18n() and everything reads it through t().
 */
let i18n = createI18n(undefined)

function initI18n(): void {
  i18n = createI18n(settingsLanguage())
}

function settingsLanguage(): string {
  return resolveAppLanguage(
    settings.language,
    app.getLocale() || app.getPreferredSystemLanguages()[0]
  )
}

function t(key: string, values?: Record<string, unknown>): string {
  return i18n.t(key, values ?? {})
}

const PDF_EXT = /\.pdf$/i
// Media and converted documents share the HTML path: images get Marky's image viewer, audio
// and video Chromium's players, office files and e-books a generated page in the webview.
const HTML_EXT = {
  test: (path: string): boolean =>
    /\.html?$/i.test(path) || MEDIA_EXT.test(path) || CONVERT_EXT.test(path)
}

/** HTML pages, office files and e-books: they scroll in the webview and keep a reading position. */
const PAGE_EXT = {
  test: (path: string): boolean => /\.html?$/i.test(path) || CONVERT_EXT.test(path)
}

/** Session partition the sandboxed HTML <webview> renders under. Not
 * "persist:"-prefixed, so it's in-memory only and gone when the app quits —
 * opened HTML files get no cookies/storage that outlive the window. */
const HTML_VIEW_PARTITION = 'html-viewer'

// The app was called Marky; keep reading settings, recents and positions from there.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), 'marky'))
}

/** Windows draws its own title bar, with one document renderer per tab. */
const TABBED = process.platform === 'win32'
const TAB_BAR_HEIGHT = 40
// Native occlusion tracking can leave a tab view "hidden" after the window
// shows, painting a black document until the window is resized.
if (TABBED) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

/**
 * Every document renderer and the window it sits in: the window's own page on
 * macOS, each tab's view on Windows. Per-document state below is keyed by the
 * renderer's WebContents id.
 */
const docWindows = new Map<WebContents, BrowserWindow>()
/** Tabs of each Windows window, keyed by BrowserWindow id. */
const tabStrips = new Map<number, { views: WebContentsView[]; active: WebContentsView }>()

/** One markdown/text/PDF file watcher per document renderer. */
const watchers = new Map<number, FSWatcher>()
/** The open document path, owned by main, for each document renderer. */
const openDocs = new Map<number, string>()
const documentViews = new Map<number, DocumentViewState>()
const navigation = new Map<number, DocumentNavigation>()
/** Files handed to us (Finder "open with", CLI args) before the app is ready. */
const pendingOpenPaths: string[] = []
let readingPositions: ReadingPositions

// ─── settings (theme, transparency) ─────────────────────────────────────────

let settingsFilePath = ''
let settings: AppSettings = { ...DEFAULT_SETTINGS }

/** Windows tabs are views stacked over the window; transparent, they leave
 * stale frames behind (Electron/Chromium compositing), so there is no clear
 * theme there: it falls back to its own light or dark. */
const THEMES = TABBED ? THEME_MODES.filter((mode) => mode !== 'clear') : THEME_MODES
const platformSettings = (s: AppSettings): AppSettings =>
  TABBED && s.theme === 'clear' ? { ...s, theme: s.clearAppearance } : s

function loadSettings(): void {
  settingsFilePath = join(app.getPath('userData'), 'settings.json')
  try {
    settings = platformSettings(
      normalizeSettings(JSON.parse(readFileSync(settingsFilePath, 'utf-8')))
    )
  } catch {
    // First run keeps the defaults. A damaged file is set aside first, so the next
    // save does not destroy what could still be recovered by hand.
    try {
      if (existsSync(settingsFilePath)) copyFileSync(settingsFilePath, `${settingsFilePath}.damaged`)
    } catch {
      /* nothing more to keep */
    }
  }
}

function themeState(): ThemeState {
  return {
    dark: nativeTheme.shouldUseDarkColors,
    mode: settings.theme,
    opacity: settings.opacity
  }
}

/**
 * macOS draws the blur behind the window (vibrancy); Windows 11 has an
 * equivalent in acrylic. Elsewhere the window simply stays see-through and
 * the renderer's alpha is all there is.
 */
const appliedMaterial = new WeakMap<BrowserWindow, boolean>()
function applyWindowMaterial(win: BrowserWindow): void {
  if (isDocumentOutputWindow(win)) return
  const clear = settings.theme === 'clear'
  // Each call makes the OS recompose the window; skip it for light <-> dark.
  if (appliedMaterial.get(win) === clear) return
  appliedMaterial.set(win, clear)
  if (process.platform === 'darwin') {
    win.setVibrancy(clear ? 'under-window' : null)
  } else if (process.platform === 'win32') {
    win.setBackgroundMaterial(clear && !TABBED ? 'acrylic' : 'none')
  }
}

/** Send the theme to every renderer, once per change (the OS reports its own change too). */
let lastThemeSent = ''
/** Light or dark as last sent; set at launch. */
let shownDark: boolean | undefined
let themeSeq = 0
async function broadcastTheme(dark?: boolean): Promise<void> {
  const state = dark === undefined ? themeState() : { ...themeState(), dark }
  const key = JSON.stringify(state)
  if (key === lastThemeSent) return
  lastThemeSent = key
  const flip = shownDark !== undefined && shownDark !== state.dark
  shownDark = state.dark
  const seq = ++themeSeq
  if (!TABBED || !flip) {
    broadcast('theme:updated', state)
    return
  }
  // Windows: the tab bar and the document are separate views and cannot animate in
  // step, so each window is covered by one picture of its old look that sweeps away
  // once both have drawn the new theme (theme-sweep.ts).
  const uncovers = await Promise.all(
    [...tabStrips.keys()].map((id) => {
      const win = BrowserWindow.fromId(id)
      return win ? coverForTheme(win, activeDoc(win)) : undefined
    })
  )
  // A newer change came in while covering; it has sent its own theme.
  if (seq === themeSeq) broadcast('theme:updated', state)
  for (const uncover of uncovers) void uncover?.()
}

/** Push the current theme to the OS, every window's chrome, and the menu. */
function applyTheme(): void {
  const source = settings.theme === 'clear' ? settings.clearAppearance : settings.theme
  // Setting themeSource makes every page restyle for the OS color scheme, which would
  // hold up our own message behind it. For an explicit light or dark the pages get the
  // new theme first; 'system' has to ask the OS, so it goes in order.
  if (source === 'system') nativeTheme.themeSource = source
  for (const win of BrowserWindow.getAllWindows()) applyWindowMaterial(win)
  // Menu work is not needed for the new colors; keep it off the repaint path.
  void broadcastTheme(source === 'system' ? undefined : source === 'dark').then(() =>
    setImmediate(() => {
      nativeTheme.themeSource = source
      rebuildMenu()
      syncDocumentMenu()
    })
  )
}

function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const next = platformSettings(normalizeSettings({ ...settings, ...patch }))
  // Commit only after saving succeeds, so the page can report a save failure.
  // Written beside and renamed over, so a crash mid-write never leaves half a file.
  writeFileSync(`${settingsFilePath}.tmp`, JSON.stringify(next, null, 2))
  renameSync(`${settingsFilePath}.tmp`, settingsFilePath)
  const previous = settings
  settings = next
  if (next.language !== previous.language) {
    void i18n.changeLanguage(settingsLanguage())
    broadcast('locale:updated', i18n.language)
    rebuildMenu()
    syncDocumentMenu()
  }
  if (next.theme !== previous.theme || next.clearAppearance !== previous.clearAppearance)
    applyTheme()
  else if (next.opacity !== previous.opacity) void broadcastTheme()
  broadcast('settings:updated', settings)
  return settings
}

function setTheme(mode: ThemeMode): void {
  try {
    updateSettings({ theme: mode })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), String(err))
  }
}

function setClearAppearance(appearance: ClearAppearance): void {
  try {
    updateSettings({ clearAppearance: appearance })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), String(err))
  }
}

/** Step the clear theme's background alpha. Only meaningful while it's on. */
function adjustOpacity(delta: number): void {
  try {
    updateSettings({ opacity: settings.opacity + delta })
  } catch (err) {
    dialog.showErrorBox(t('settings.saveFailed'), String(err))
  }
}

// ─── recent files ────────────────────────────────────────────────────────────

let recentFiles: RecentFiles
let bookmarks: Bookmarks
/** Latest folder search per document; each keystroke stops the walk before it. */
const folderSearches = new Map<number, number>()
let highlights: Highlights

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

function bookmarkHere(doc: WebContents, page?: number): boolean {
  const path = openDocs.get(doc.id)
  return Boolean(path && bookmarkOnScreen(doc, path, page))
}

/**
 * Pages in the webview run no script of their own, so main keeps their reading position:
 * it restores the saved scroll once a page loads, then reads the scroll once a second
 * from an isolated world (which works with the page's JavaScript off).
 */
const guestRestores = new Map<number, ReadingPosition>()
/** Each document's webview guest, for reloading a page that changed on disk. */
const guests = new Map<number, WebContents>()

/** A page changed on disk: show the new version where the reader was. */
function reloadPage(doc: WebContents, path: string): void {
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
const GUEST_SCROLL_POLL_MS = 1000

function followGuestScroll(doc: WebContents, guest: WebContents): void {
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
      '[document.scrollingElement?.scrollTop ?? 0, document.scrollingElement?.scrollLeft ?? 0]'
    ).catch(() => null)
    if (!Array.isArray(value) || openDocs.get(id) !== path) return
    const key = value.join(',')
    if (key === last) return
    last = key
    const position = normalizeReadingPosition({
      zoom: documentViews.get(id)?.zoom ?? 1,
      scrollTop: value[0],
      scrollLeft: value[1]
    })
    if (!position) return
    readingPositions.set(path, position)
    navigation.get(id)?.updatePosition(path, position)
    syncBookmarkHere(doc)
  }
  guest.on('did-finish-load', () => {
    const position = guestRestores.get(id)
    guestRestores.delete(id)
    const restored = position
      ? run(`document.scrollingElement?.scrollTo(${position.scrollLeft}, ${position.scrollTop})`)
      : Promise.resolve()
    // Polling starts after the restore, so it never saves the page's first scroll of 0.
    void restored.catch(() => undefined).then(() => {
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

/** Last "bookmarked here" each document was told, so a scroll sends only changes. */
const bookmarkHereSent = new Map<number, boolean>()
function syncBookmarkHere(doc: WebContents): void {
  const here = bookmarkHere(doc)
  if (bookmarkHereSent.get(doc.id) === here) return
  bookmarkHereSent.set(doc.id, here)
  doc.send('bookmark:here', here)
}

function bookmarksChanged(): void {
  broadcast('bookmarks:updated', bookmarks.list())
  for (const doc of docWindows.keys()) syncBookmarkHere(doc)
}

function listRecent(): RecentEntry[] {
  return recentFiles.list()
}

function addRecent(filePath: string): void {
  recentFiles.add(filePath)
  app.addRecentDocument(filePath)
  broadcast('recent:updated', listRecent())
}

function removeRecent(filePath: string): void {
  recentFiles.remove(filePath)
  broadcast('recent:updated', listRecent())
}

function setRecentPinned(filePath: string, pinned: boolean): void {
  recentFiles.setPinned(filePath, pinned)
  broadcast('recent:updated', listRecent())
}

function broadcast(channel: string, payload: unknown): void {
  for (const doc of docWindows.keys()) doc.send(channel, payload)
  // Windows' tab bars follow the theme and language too.
  for (const id of tabStrips.keys()) BrowserWindow.fromId(id)?.webContents.send(channel, payload)
}

/** How long a deleted file may stay gone before the reader is told (save-by-rename comes back). */
const MISSING_GRACE_MS = 1500

function watchFile(doc: WebContents, filePath: string): void {
  void watchers.get(doc.id)?.close()
  const pdf = PDF_EXT.test(filePath)
  let missing: ReturnType<typeof setTimeout> | undefined
  const setMissing = (gone: boolean): void => {
    // A timer can outlive this watcher; the file's state on disk decides.
    if (gone && existsSync(filePath)) return
    if (!doc.isDestroyed() && openDocs.get(doc.id) === filePath) doc.send('file:missing', gone)
  }
  // Copy tools such as scp write a PDF in chunks: reload once its size settles.
  const watcher = watch(filePath, {
    ignoreInitial: true,
    awaitWriteFinish: pdf && { stabilityThreshold: 1000 }
  })
  const reload = async (): Promise<void> => {
    clearTimeout(missing)
    setMissing(false)
    try {
      if (PAGE_EXT.test(filePath)) {
        reloadPage(doc, filePath)
        return
      }
      if (pdf) {
        const data = await readFile(filePath)
        // A write that stalled past the threshold is still partial: the next event brings the rest.
        if (isCompletePdf(data) && !doc.isDestroyed())
          doc.send('file:changed-pdf', { path: filePath, data })
        return
      }
      const content = await readFile(filePath, 'utf-8')
      if (!doc.isDestroyed())
        doc.send('file:changed', { path: filePath, content: asMarkdown(filePath, content) })
    } catch {
      /* file briefly unavailable during save — ignore */
    }
  }
  // Replace-by-rename arrives as unlink then add (or change, depending on the platform).
  watcher.on('change', reload).on('add', reload)
  // Deleted or moved away: the reader keeps the last copy, with a note that it is gone.
  watcher.on('unlink', () => {
    clearTimeout(missing)
    missing = setTimeout(() => setMissing(true), MISSING_GRACE_MS)
  })
  watchers.set(doc.id, watcher)
}

// ─── opening files ──────────────────────────────────────────────────────────

/**
 * Document renderers that have registered their IPC listeners, and files
 * waiting for that to happen. `send` drops messages that arrive before the
 * renderer is listening, which is why a cold-start open used to land on the
 * home screen until the file was opened a second time.
 */
const readyDocs = new Set<number>()
const pendingFiles = new Map<number, string>()
const pendingSettings = new Set<number>()
/** Tabs made to hold the settings page; closing the page closes the tab. */
const settingsTabs = new Set<number>()

/** Open a file in a document renderer now, or as soon as it is listening. */
function openInDoc(doc: WebContents, filePath: string): void {
  if (readyDocs.has(doc.id)) void navigation.get(doc.id)?.open(resolve(filePath))
  else pendingFiles.set(doc.id, filePath)
}

/** The images in a file's folder, in Explorer/Finder order, for previous and next. */
async function siblingImages(filePath: string): Promise<string[]> {
  const dir = dirname(filePath)
  const names = (await readdir(dir)).filter((name) => IMAGE_EXT.test(name))
  return names
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map((name) => join(dir, name))
}

async function loadFile(
  doc: WebContents,
  target: NavigationTarget,
  isCurrent: () => boolean
): Promise<{ position?: ReadingPosition } | null> {
  const filePath = target.path
  try {
    if (PDF_EXT.test(filePath)) {
      const data = await readFile(filePath)
      if (!isCurrent() || doc.isDestroyed()) return null
      const position = target.position ??
        readingPositions.get(filePath) ?? {
          zoom: settings.defaultZoom,
          scrollTop: 0,
          scrollLeft: 0,
          page: 1
        }
      openDocs.set(doc.id, filePath)
      doc.send('file:opened-pdf', {
        path: filePath,
        data,
        position
      })
      watchFile(doc, filePath)
      addRecent(filePath)
      growWindow(doc)
      return { position }
    }

    if (HTML_EXT.test(filePath)) {
      if (!(await stat(filePath)).isFile()) throw new Error(t('dialog.notAFile'))
      if (!isCurrent() || doc.isDestroyed()) return null
      const image = IMAGE_EXT.test(filePath)
        ? { data: await readFile(filePath), siblings: await siblingImages(filePath) }
        : undefined
      const page = CONVERT_EXT.test(filePath)
        ? await convertedPage(filePath, app.getPath('temp'))
        : filePath
      if (!isCurrent() || doc.isDestroyed()) return null
      // Pages scroll inside the webview; it restores this once the page has loaded.
      const position = PAGE_EXT.test(filePath)
        ? (target.position ?? readingPositions.get(filePath))
        : undefined
      if (position && !target.hash) guestRestores.set(doc.id, position)
      else guestRestores.delete(doc.id)
      doc.send('file:opened-html', {
        path: filePath,
        url: pathToFileURL(page).href + (target.hash ?? ''),
        image
      })
      openDocs.set(doc.id, filePath)
      if (PAGE_EXT.test(filePath)) watchFile(doc, filePath)
      else {
        void watchers.get(doc.id)?.close()
        watchers.delete(doc.id)
      }
      addRecent(filePath)
      growWindow(doc)
      return { position }
    }

    const content = asMarkdown(filePath, await readFile(filePath, 'utf-8'))
    if (!isCurrent() || doc.isDestroyed()) return null
    const position = target.position ??
      readingPositions.get(filePath) ?? {
        zoom: settings.defaultZoom,
        scrollTop: 0,
        scrollLeft: 0
      }
    openDocs.set(doc.id, filePath)
    doc.send('file:opened', {
      path: filePath,
      content,
      baseUrl: pathToFileURL(filePath).href,
      position,
      // A new link targets its fragment; back/forward restores that visit's position.
      hash: target.position ? undefined : target.hash
    })
    watchFile(doc, filePath)
    addRecent(filePath)
    growWindow(doc)
    return { position }
  } catch (err) {
    if (isCurrent() && !doc.isDestroyed())
      dialog.showErrorBox(t('dialog.openFailedTitle'), openErrorText(err, filePath))
    return null
  }
}

/** A reader-facing reason a file could not be opened, in the app's language. */
function openErrorText(err: unknown, path: string): string {
  const code = (err as NodeJS.ErrnoException | null)?.code
  const reason =
    code === 'ENOENT'
      ? t('dialog.fileNotFound')
      : code === 'EACCES' || code === 'EPERM'
        ? t('dialog.noPermission')
        : code === 'EISDIR'
          ? t('dialog.notAFile')
          : code === 'EBUSY'
            ? t('dialog.fileBusy')
            : CONVERT_EXT.test(path)
              ? t('dialog.convertFailed')
              : err instanceof Error
                ? err.message
                : String(err)
  return `${reason}\n\n${path}`
}

async function openFileDialog(doc: WebContents): Promise<void> {
  const win = docWindows.get(doc)
  if (!win) return
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    // The first filter is the one the dialog starts with: show every openable document.
    filters: [
      { name: t('dialog.filters.documents'), extensions: OPEN_EXTENSIONS },
      { name: t('dialog.filters.markdown'), extensions: MARKDOWN_EXTENSIONS },
      { name: t('dialog.filters.pdf'), extensions: ['pdf'] },
      { name: t('dialog.filters.html'), extensions: ['html', 'htm'] },
      { name: t('dialog.filters.code'), extensions: Object.keys(CODE_EXTENSIONS) },
      { name: t('dialog.filters.media'), extensions: MEDIA_EXTENSIONS },
      { name: t('dialog.filters.office'), extensions: [...CONVERT_EXTENSIONS, 'ipynb'] },
      { name: t('dialog.filters.all'), extensions: ['*'] }
    ]
  })
  if (!canceled && filePaths[0]) await navigation.get(doc.id)?.open(resolve(filePaths[0]))
}

/**
 * Cmd/Ctrl+W. With a file open, close the document and drop back to the home screen
 * (recent files), keeping the window or tab. Only from the home screen does it close
 * the tab (Windows; the window goes with its last tab) or the window (macOS).
 */
function closeOrHome(doc: WebContents): void {
  if (documentViews.get(doc.id)?.settingsOpen) {
    doc.send('settings:close')
    return
  }
  if (openDocs.has(doc.id)) {
    closedFiles.push(openDocs.get(doc.id)!)
    if (closedFiles.length > 20) closedFiles.shift()
    navigation.get(doc.id)?.clear()
    void watchers.get(doc.id)?.close()
    watchers.delete(doc.id)
    openDocs.delete(doc.id)
    doc.send('file:closed')
    if (TABBED) syncTabs(docWindows.get(doc))
  } else if (TABBED) {
    closeTab(doc)
  } else {
    docWindows.get(doc)?.close()
  }
}

function toggleTheme(): void {
  const appearance = nativeTheme.shouldUseDarkColors ? 'light' : 'dark'
  if (settings.theme === 'clear') setClearAppearance(appearance)
  else setTheme(appearance)
}

/** The document renderer a window shows: its own page, or its active tab. */
function activeDoc(win: BrowserWindow | null | undefined): WebContents | undefined {
  if (!win || win.isDestroyed()) return undefined
  const strip = tabStrips.get(win.id)
  if (strip) return strip.active.webContents
  return docWindows.has(win.webContents) ? win.webContents : undefined
}

function focusedDoc(): WebContents | undefined {
  return activeDoc(BrowserWindow.getFocusedWindow())
}

function focusedOrNewDoc(): WebContents {
  return (
    focusedDoc() ??
    BrowserWindow.getAllWindows()
      .map(activeDoc)
      .find((doc) => doc !== undefined) ??
    createWindow()
  )
}

function canFindDocument(doc: WebContents | undefined): boolean {
  if (!doc) return false
  const path = openDocs.get(doc.id)
  return Boolean(path && !documentViews.get(doc.id)?.settingsOpen)
}

function canOutputDocument(doc: WebContents | undefined): boolean {
  const win = doc && docWindows.get(doc)
  return Boolean(
    doc &&
    win &&
    canFindDocument(doc) &&
    !PDF_EXT.test(openDocs.get(doc.id) ?? '') &&
    !HTML_EXT.test(openDocs.get(doc.id) ?? '') &&
    !isDocumentOutputBusy(win)
  )
}

function requestDocumentOutput(doc: WebContents, action: DocumentOutputAction): void {
  const path = openDocs.get(doc.id)
  const owner = docWindows.get(doc)
  if (!path || !owner || !canOutputDocument(doc)) return
  void outputDocument({
    owner,
    path,
    action,
    lineSpacing: settings.lineSpacing,
    locale: i18n.language,
    t,
    onBusyChange: syncDocumentMenu
  })
}

function navigationState(doc: WebContents | undefined): NavigationState {
  return doc && !documentViews.get(doc.id)?.settingsOpen
    ? (navigation.get(doc.id)?.state ?? EMPTY_NAVIGATION)
    : EMPTY_NAVIGATION
}

function syncDocumentMenu(): void {
  const doc = focusedDoc()
  const item = Menu.getApplicationMenu()?.getMenuItemById('find-document')
  if (item) item.enabled = canFindDocument(doc)
  for (const id of ['print-document', 'export-document-pdf']) {
    const outputItem = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (outputItem) outputItem.enabled = canOutputDocument(doc)
  }
  const state = navigationState(doc)
  const back = Menu.getApplicationMenu()?.getMenuItemById('navigate-back')
  const forward = Menu.getApplicationMenu()?.getMenuItemById('navigate-forward')
  if (back) back.enabled = state.canGoBack
  if (forward) forward.enabled = state.canGoForward
}

function navigateDocument(doc: WebContents, direction: NavigationDirection): void {
  if (!documentViews.get(doc.id)?.settingsOpen) void navigation.get(doc.id)?.move(direction)
}

function openSettings(): void {
  // Windows: settings get a tab of their own, or the one that already has them.
  const focused = BrowserWindow.getFocusedWindow()
  const strip = TABBED && focused ? tabStrips.get(focused.id) : undefined
  if (focused && strip) {
    const open = strip.views.find((view) => documentViews.get(view.webContents.id)?.settingsOpen)
    if (open) activateTab(open.webContents)
    else {
      // Grow first and open on the settings page from the first paint: neither the
      // resize nor a flash of the home screen happens while the tab is showing.
      growHome(focused)
      const doc = addTab(focused, undefined, true)
      settingsTabs.add(doc.id)
    }
    return
  }
  const doc = focusedOrNewDoc()
  if (!readyDocs.has(doc.id)) {
    pendingSettings.add(doc.id)
    return
  }
  const win = docWindows.get(doc)
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  doc.send('settings:open', false)
}

/** Resolve Markdown's relative links against the document, not the app's URL. */
function documentLink(
  doc: WebContents,
  path: string,
  href?: string,
  guest?: WebContents
): { url: string; open?: () => void } | undefined {
  if (!href) return undefined
  const link = resolveDocumentLink(path, href)
  if (!link) return undefined
  if (link.kind === 'external')
    return { url: link.url, open: () => void shell.openExternal(link.url) }
  if (link.kind === 'document')
    return {
      url: link.url,
      open: () => {
        if (guest && link.path === path && link.hash) void guest.loadURL(link.url)
        else void navigation.get(doc.id)?.open(link.path, link.hash)
      }
    }
  return { url: link.url }
}

function showDocumentContextMenu(
  doc: WebContents,
  selectionText: string,
  href?: string,
  guest?: WebContents,
  pdf?: { spread: boolean; continuous: boolean },
  highlight?: HighlightMenuState,
  pdfPage?: number
): void {
  const path = openDocs.get(doc.id)
  const win = docWindows.get(doc)
  if (!path || !win || doc.isDestroyed()) return
  const view = documentViews.get(doc.id) ?? {
    zoom: 1,
    hasHeadings: false,
    hasFolder: false,
    sidebarOpen: false,
    sidebarWidth: 0,
    settingsOpen: false,
    pdfSpread: false
  }
  if (view.settingsOpen) return
  showDocumentMenu({
    window: win,
    contents: doc,
    path,
    t,
    defaultZoom: settings.defaultZoom,
    view: { ...view, hasHeadings: !PDF_EXT.test(path) && !HTML_EXT.test(path) && view.hasHeadings },
    selectionText,
    pdf: PDF_EXT.test(path) ? pdf : undefined,
    selectAll: () => {
      if (guest) guest.selectAll()
      else doc.send('document:select-all')
    },
    link: documentLink(doc, path, href, guest),
    highlight: highlight && !PDF_EXT.test(path) && !HTML_EXT.test(path) ? highlight : undefined,
    output:
      !PDF_EXT.test(path) && !HTML_EXT.test(path)
        ? (action) => requestDocumentOutput(doc, action)
        : undefined,
    outputEnabled: canOutputDocument(doc),
    // Images and media keep no reading position, so they take no bookmark.
    bookmark: HTML_EXT.test(path) && !PAGE_EXT.test(path) ? undefined : { here: bookmarkHere(doc, pdfPage), page: pdfPage },
    close: () => closeOrHome(doc)
  })
}

function webPreferences(role: 'document' | 'tab-bar', settingsTab = false): WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    sandbox: false,
    webviewTag: role === 'document',
    // Read back in the preload script, so the renderer has the language
    // before its first paint and never flashes the wrong one.
    additionalArguments: [
      `--app-locale=${i18n.language}`,
      ...(role === 'tab-bar' ? ['--tab-bar'] : TABBED ? ['--tabbed'] : []),
      ...(settingsTab ? ['--settings-tab'] : [])
    ]
  }
}

function loadRenderer(contents: WebContents): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    void contents.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void contents.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const windowStatePath = (): string => join(app.getPath('userData'), 'window-state.json')

function readSavedWindow(): SavedWindow | null {
  try {
    return normalizeSavedWindow(JSON.parse(readFileSync(windowStatePath(), 'utf-8')))
  } catch {
    return null
  }
}

/** Remember the last window's size and place for the next one. */
function saveWindow(win: BrowserWindow): void {
  try {
    const saved: SavedWindow = { ...win.getNormalBounds(), maximized: win.isMaximized() }
    writeFileSync(windowStatePath(), JSON.stringify(saved))
  } catch {
    /* best effort: the next window falls back to the size preset */
  }
}

/** Windows still at the home screen's compact size, waiting for their first file. */
const homeSized = new WeakSet<BrowserWindow>()

function settingBounds(area: Electron.Rectangle): ReturnType<typeof windowBounds> {
  return windowBounds(
    settings.windowSize,
    area,
    screen.getAllDisplays().map((display) => display.workArea),
    settings.windowSize === 'remember' ? readSavedWindow() : null
  )
}

/** The first file opened from the home screen grows the window to the size setting. */
function growWindow(doc: WebContents): void {
  const win = docWindows.get(doc)
  if (win) growHome(win)
}

function growHome(win: BrowserWindow): void {
  if (!homeSized.delete(win) || win.isMaximized() || win.isFullScreen()) return
  const { bounds, maximized } = settingBounds(screen.getDisplayMatching(win.getBounds()).workArea)
  if (maximized) win.maximize()
  else win.setBounds(bounds, true)
}

/** Returns the new window's document renderer (its first tab on Windows). */
function createWindow(filePath?: string): WebContents {
  const area = screen.getPrimaryDisplay().workArea
  const { bounds, maximized } = filePath
    ? settingBounds(area)
    : { bounds: homeBounds(area), maximized: false }
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 480,
    minHeight: 360,
    show: false,
    autoHideMenuBar: false,
    // The Windows exe is stock Electron (Smart App Control), so it has no
    // embedded app icon; give the window one for the taskbar and Alt+Tab,
    // on a filled tile like the macOS icon so it reads on any taskbar.
    icon: process.platform === 'win32' ? appIcon : undefined,
    // macOS keeps its traffic lights over the toolbar; Windows draws its own
    // title bar (the tab bar), menu included.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : TABBED ? 'hidden' : 'default',
    // No `transparent: true` — it cancels out vibrancy on macOS. The window
    // stays a normal one; the clear theme swaps its content view for a
    // blurred material and the renderer paints over it with alpha.
    backgroundColor: '#00000000',
    vibrancy:
      settings.theme === 'clear' && process.platform === 'darwin' ? 'under-window' : undefined,
    visualEffectState: 'followWindow',
    webPreferences: webPreferences(TABBED ? 'tab-bar' : 'document')
  })

  applyWindowMaterial(win)
  if (TABBED) prepareThemeSweep(win)

  win.once('ready-to-show', () => (maximized ? win.maximize() : win.show()))
  if (!filePath) homeSized.add(win)
  // A window that never left the home screen would teach "remember" the home size.
  win.on('close', () => {
    if (!homeSized.has(win)) saveWindow(win)
  })
  win.on('focus', syncDocumentMenu)

  if (!TABBED) {
    setupDoc(win.webContents, win, filePath)
    loadRenderer(win.webContents)
    return win.webContents
  }

  // The window's own page is the tab bar; tabs are views stacked below it.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  // Some loads skip will-navigate (a link dropped on the bar); put the bar back.
  win.webContents.on('did-navigate', (_event, url) => {
    const own = process.env.ELECTRON_RENDERER_URL
    if (own ? !url.startsWith(own) : !url.startsWith('file:')) loadRenderer(win.webContents)
  })
  win.on('resize', () => layoutTabs(win))
  win.on('maximize', () => syncTabs(win))
  win.on('unmaximize', () => syncTabs(win))
  win.on('closed', () => {
    // A view's renderer outlives its window unless closed explicitly.
    for (const view of tabStrips.get(win.id)?.views ?? []) view.webContents.close()
    tabStrips.delete(win.id)
  })
  loadRenderer(win.webContents)
  return addTab(win, filePath)
}

/** Wire up a document renderer: its navigation, cleanup, and the HTML guest lockdown. */
function setupDoc(doc: WebContents, win: BrowserWindow, filePath?: string): void {
  const id = doc.id
  docWindows.set(doc, win)
  navigation.set(
    id,
    new DocumentNavigation(
      (target, isCurrent) => loadFile(doc, target, isCurrent),
      (state) => {
        if (!doc.isDestroyed()) doc.send('navigation:updated', state)
        syncDocumentMenu()
        syncTabs(win)
      }
    )
  )
  if (filePath) pendingFiles.set(id, filePath)

  // Intercept only keys sent to this PDF renderer. Native dialogs and
  // Renderer dispatch preserves editable fields (including PDF search) and
  // restricts the document selection to the currently rendered page.
  doc.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      input.key.toLowerCase() === 'a' &&
      (process.platform === 'darwin' ? input.meta : input.control) &&
      !input.shift &&
      !input.alt &&
      PDF_EXT.test(openDocs.get(id) ?? '') &&
      !documentViews.get(id)?.settingsOpen
    ) {
      event.preventDefault()
      doc.send('document:select-all')
    }
  })

  doc.once('destroyed', () => {
    docWindows.delete(doc)
    navigation.get(id)?.clear()
    navigation.delete(id)
    readingPositions.flush()
    void watchers.get(id)?.close()
    watchers.delete(id)
    openDocs.delete(id)
    guestRestores.delete(id)
    bookmarkHereSent.delete(id)
    folderSearches.delete(id)
    documentViews.delete(id)
    readyDocs.delete(id)
    pendingFiles.delete(id)
    pendingSettings.delete(id)
    settingsTabs.delete(id)
  })

  doc.setWindowOpenHandler(({ url }) => {
    const path = openDocs.get(id)
    if (path) documentLink(doc, path, url)?.open?.()
    return { action: 'deny' }
  })
  // The React app stays loaded; source links are dispatched through the file API.
  doc.on('will-navigate', (event) => event.preventDefault())

  // Lock down the HTML <webview>'s guest regardless of what the renderer
  // requests — the renderer is our own code, but this is the real security
  // boundary against a malicious document opened inside it.
  doc.on('will-attach-webview', (event, webPreferences, params) => {
    if (params.partition !== HTML_VIEW_PARTITION) {
      event.preventDefault()
      return
    }
    webPreferences.javascript = false
    webPreferences.plugins = false
    webPreferences.webSecurity = true
    webPreferences.allowRunningInsecureContent = false
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    delete webPreferences.preload
  })

  doc.on('did-attach-webview', (_event, guest) => {
    followGuestScroll(doc, guest)
    // Guest key events do not bubble into App, where the floating panel lives.
    guest.on('before-input-event', (_e, input) => {
      if (
        input.type === 'keyDown' &&
        input.key === 'Escape' &&
        !input.meta &&
        !input.control &&
        !input.alt &&
        canFindDocument(doc) &&
        HTML_EXT.test(openDocs.get(id) ?? '')
      )
        doc.send('document:find-close')
    })
    guest.on('context-menu', (_e, params) => {
      const path = openDocs.get(id)
      if (!path || !HTML_EXT.test(path)) return
      showDocumentContextMenu(doc, params.selectionText, params.linkURL, guest)
    })
  })
}

// ─── tabs (Windows) ─────────────────────────────────────────────────────────

function addTab(win: BrowserWindow, filePath?: string, settingsTab = false): WebContents {
  const view = new WebContentsView({ webPreferences: webPreferences('document', settingsTab) })
  view.setBackgroundColor('#00000000')
  const strip = tabStrips.get(win.id)
  if (strip) strip.views.push(view)
  else tabStrips.set(win.id, { views: [view], active: view })
  win.contentView.addChildView(view)
  setupDoc(view.webContents, win, filePath)
  loadRenderer(view.webContents)
  activateTab(view.webContents)
  return view.webContents
}

// prettier-ignore
function tabOf(
  doc: WebContents
):
  | {
      win: BrowserWindow
      strip: { views: WebContentsView[]; active: WebContentsView }
      index: number
    }
  | undefined {
  const win = docWindows.get(doc)
  const strip = win && tabStrips.get(win.id)
  const index = strip?.views.findIndex((view) => view.webContents === doc) ?? -1
  return win && strip && index >= 0 ? { win, strip, index } : undefined
}

function activateTab(doc: WebContents): void {
  const tab = tabOf(doc)
  if (!tab) return
  tab.strip.active = tab.strip.views[tab.index]
  // Only the active tab stays attached to the window.
  for (const view of tab.strip.views)
    if (view !== tab.strip.active) tab.win.contentView.removeChildView(view)
  tab.win.contentView.addChildView(tab.strip.active)
  layoutTabs(tab.win)
  doc.focus()
  syncTabs(tab.win)
  syncDocumentMenu()
}

function closeTab(doc: WebContents): void {
  const tab = tabOf(doc)
  if (!tab) return
  const { win, strip, index } = tab
  if (strip.views.length === 1) {
    win.close()
    return
  }
  const [view] = strip.views.splice(index, 1)
  win.contentView.removeChildView(view)
  doc.close()
  if (strip.active === view)
    activateTab(strip.views[Math.min(index, strip.views.length - 1)].webContents)
  else syncTabs(win)
}

/** Ctrl+Tab and Ctrl+Shift+Tab: the next or previous tab, wrapping around. */
function switchTab(step: 1 | -1): void {
  const doc = focusedDoc()
  const tab = doc && tabOf(doc)
  if (!tab || tab.strip.views.length < 2) return
  const count = tab.strip.views.length
  activateTab(tab.strip.views[(tab.index + step + count) % count].webContents)
}

/** Ctrl+1–8 pick that tab; Ctrl+9 the last, as in browsers. */
function goToTab(number: number): void {
  const doc = focusedDoc()
  const tab = doc && tabOf(doc)
  if (!tab) return
  const view = number === 9 ? tab.strip.views.at(-1) : tab.strip.views[number - 1]
  if (view) activateTab(view.webContents)
}

/** Files closed most recently last; Ctrl+Shift+T opens them again. */
const closedFiles: string[] = []

function reopenClosed(): void {
  const path = closedFiles.pop()
  if (!path) return
  const doc = focusedDoc()
  const win = doc && docWindows.get(doc)
  // An empty tab takes it; otherwise it gets a tab of its own, or a window off Windows.
  if (doc && !openDocs.has(doc.id) && readyDocs.has(doc.id)) void navigation.get(doc.id)?.open(path)
  else if (win && tabStrips.has(win.id)) addTab(win, path)
  else createWindow(path)
}

function newTab(): void {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && tabStrips.has(focused.id)) addTab(focused)
  else createWindow()
}

function layoutTabs(win: BrowserWindow): void {
  const [width, height] = win.getContentSize()
  for (const view of tabStrips.get(win.id)?.views ?? [])
    view.setBounds({
      x: 0,
      y: TAB_BAR_HEIGHT,
      width,
      height: Math.max(0, height - TAB_BAR_HEIGHT)
    })
}

/** Send a window's tab bar its tabs, the active tab's history, and the maximized state. */
function syncTabs(win: BrowserWindow | undefined): void {
  const strip = win && !win.isDestroyed() ? tabStrips.get(win.id) : undefined
  if (!win || !strip) return
  const active = strip.active.webContents
  const view = documentViews.get(active.id)
  win.webContents.send('tabs:updated', {
    tabs: strip.views.map((view) => ({
      id: view.webContents.id,
      path: openDocs.get(view.webContents.id) ?? null,
      settings: Boolean(documentViews.get(view.webContents.id)?.settingsOpen)
    })),
    activeId: active.id,
    navigation: navigationState(active),
    maximized: win.isMaximized(),
    sidebarWidth:
      // The document reports the sidebar as shown on screen (it may have only Bookmarks).
      view?.sidebarOpen && !view.settingsOpen
        ? view.sidebarWidth
        : null
  })
}

/** A document renderer showing the home screen with no document on the way to it. */
function emptyDoc(): WebContents | undefined {
  const isEmpty = (doc: WebContents): boolean => !openDocs.has(doc.id) && !pendingFiles.has(doc.id)
  const focused = focusedDoc()
  if (focused && isEmpty(focused)) return focused
  // On a cold start nothing is focused yet, so also take the window that
  // whenReady() just created — otherwise it stays behind on the home screen.
  return [...docWindows.keys()].find(isEmpty)
}

/** Open a file coming from the OS (Finder / Explorer / CLI): a window per document on macOS, a tab on Windows. */
function openExternalFile(filePath: string): void {
  let doc = emptyDoc()
  if (doc) {
    openInDoc(doc, filePath)
    activateTab(doc)
  } else if (TABBED) {
    const host = [BrowserWindow.getFocusedWindow(), ...BrowserWindow.getAllWindows()].find(
      (win) => win && tabStrips.has(win.id)
    )
    if (host) doc = addTab(host, filePath)
  }
  if (!doc) {
    createWindow(filePath)
    return
  }
  // The window may be minimised or sitting behind another one; the file has
  // to end up somewhere the user can actually see it.
  const win = docWindows.get(doc)
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

// macOS: opened via Finder / "open with"
app.on('open-file', (event, path) => {
  event.preventDefault()
  if (app.isReady()) openExternalFile(path)
  else pendingOpenPaths.push(path)
})

// Windows / Linux: file passed as launch argument
const argvPath = process.argv.slice(1).find((a) => OPEN_EXT.test(a))
if (argvPath) pendingOpenPaths.push(argvPath)

// single instance — route a 2nd launch's file into this process
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const p = argv.slice(1).find((a) => OPEN_EXT.test(a))
    if (p) {
      openExternalFile(p)
    } else {
      const win = BrowserWindow.getAllWindows().find((win) => !isDocumentOutputWindow(win))
      if (win) {
        if (win.isMinimized()) win.restore()
        win.focus()
      }
    }
  })
}

/** The application menu, rebuilt when the language or the Windows tab bar changes. */
function rebuildMenu(): void {
  Menu.setApplicationMenu(
    buildMenu({
      tabbed: TABBED,
      themes: THEMES,
      settings: () => settings,
      isReady: (doc) => readyDocs.has(doc.id),
      newTab,
      switchTab,
      goToTab,
      reopenClosed,
      t,
      focusedDoc,
      focusedOrNewDoc,
      canFindDocument,
      canOutputDocument,
      requestDocumentOutput,
      navigateDocument,
      openFileDialog,
      openSettings,
      closeOrHome,
      createWindow,
      toggleTheme,
      setTheme,
      setClearAppearance,
      adjustOpacity
    })
  )
}

// Guests (opened HTML documents) never get to navigate, pop up windows, or
// reach the network beyond the file they were opened from — JS is already
// off via `will-attach-webview` above, but resource tags (<img>, <link>,
// <iframe>) still fire real requests, so we cut those off at the protocol.
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (e) => e.preventDefault())
  contents.on('will-redirect', (e) => e.preventDefault())
})

app.whenReady().then(() => {
  loadSettings()
  // Sync, so a file opened at launch cannot be converted before the sweep.
  rmSync(join(app.getPath('temp'), 'marky-preview'), { recursive: true, force: true })
  recentFiles = new RecentFiles(join(app.getPath('userData'), 'recent.json'))
  highlights = new Highlights(join(app.getPath('userData'), 'highlights.json'))
  bookmarks = new Bookmarks(join(app.getPath('userData'), 'bookmarks.json'))
  readingPositions = new ReadingPositions(join(app.getPath('userData'), 'reading-positions.json'))
  initI18n()
  nativeTheme.themeSource =
    settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : 'system'
  shownDark = nativeTheme.shouldUseDarkColors
  rebuildMenu()
  registerDocumentOutputHandlers()
  registerSettingsResetHandler({
    updateSettings,
    broadcast,
    t,
    windowOf: (sender) => docWindows.get(sender)
  })

  initUpdater(t)

  session.fromPartition(HTML_VIEW_PARTITION).webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !/^(file|data|blob|about):/i.test(details.url) })
  })

  const [firstPath, ...restPaths] = pendingOpenPaths.splice(0)
  createWindow(firstPath)
  restPaths.forEach(openExternalFile)

  // The renderer calls this once its IPC listeners are attached; anything
  // queued for that window (Finder / CLI launch) goes out now.
  ipcMain.handle('renderer:ready', (e) => {
    const doc = senderDoc(e)
    if (!doc) return
    readyDocs.add(doc.id)
    // Also covers a renderer reload or a language change while it was loading.
    doc.send('locale:updated', i18n.language)
    const queued = pendingFiles.get(doc.id)
    if (queued !== undefined) {
      pendingFiles.delete(doc.id)
      openInDoc(doc, queued)
    }
    doc.send('navigation:updated', navigation.get(doc.id)?.state ?? EMPTY_NAVIGATION)
    if (pendingSettings.delete(doc.id)) doc.send('settings:open', settingsTabs.has(doc.id))
  })

  ipcMain.handle('file:open', async (e, p: unknown) => {
    const doc = senderDoc(e)
    if (doc && typeof p === 'string') await navigation.get(doc.id)?.open(resolve(p))
  })

  ipcMain.handle('document:open-link', (e, href: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof href !== 'string') return
    const path = openDocs.get(doc.id)
    if (path && !documentViews.get(doc.id)?.settingsOpen) documentLink(doc, path, href)?.open?.()
  })
  ipcMain.handle('navigation:move', (e, direction: unknown) => {
    const doc = senderDoc(e)
    if (doc && isNavigationDirection(direction)) navigateDocument(doc, direction)
  })

  ipcMain.handle('dialog:open', async (e) => {
    const doc = senderDoc(e)
    if (doc) await openFileDialog(doc)
  })

  ipcMain.on('window:grow', (e) => {
    const doc = senderDoc(e)
    if (doc) growWindow(doc)
  })
  ipcMain.on('document:view-state', (e, state: DocumentViewState) => {
    const doc = senderDoc(e)
    if (!doc || !state) return
    if (
      !DOCUMENT_ZOOM_STEPS.includes(state.zoom) ||
      typeof state.hasHeadings !== 'boolean' ||
      typeof state.hasFolder !== 'boolean' ||
      typeof state.sidebarOpen !== 'boolean' ||
      !Number.isFinite(state.sidebarWidth) ||
      typeof state.settingsOpen !== 'boolean' ||
      typeof state.pdfSpread !== 'boolean'
    ) {
      return
    }
    documentViews.set(doc.id, state)
    syncBookmarkHere(doc)
    syncDocumentMenu()
    syncTabs(docWindows.get(doc))
  })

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

  ipcMain.on('context-menu:show', (e, request: ContextMenuRequest) => {
    const doc = senderDoc(e)
    const win = doc && docWindows.get(doc)
    if (!doc || !win || !request) return
    if (
      request.type === 'document' &&
      typeof request.selectionText === 'string' &&
      (request.href === undefined || typeof request.href === 'string') &&
      (request.pdfSpread === undefined || typeof request.pdfSpread === 'boolean') &&
      (request.pdfContinuous === undefined || typeof request.pdfContinuous === 'boolean') &&
      (request.pdfPage === undefined || Number.isSafeInteger(request.pdfPage)) &&
      (request.highlight === undefined ||
        (typeof request.highlight.canAdd === 'boolean' &&
          typeof request.highlight.canRemove === 'boolean'))
    ) {
      showDocumentContextMenu(
        doc,
        request.selectionText,
        request.href,
        undefined,
        request.pdfSpread === undefined
          ? undefined
          : { spread: request.pdfSpread, continuous: request.pdfContinuous !== false },
        request.highlight,
        request.pdfPage
      )
    } else if (request.type === 'recent') {
      const path = request.path
      const entry = listRecent().find((entry) => entry.path === path)
      if (!entry) return
      showRecentMenu({
        window: win,
        path,
        t,
        pinned: entry.pinned,
        setPinned: (pinned) => setRecentPinned(path, pinned),
        open: () => openInDoc(doc, path),
        remove: () => removeRecent(path)
      })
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
  ipcMain.handle('folder:list', async (_e, dir: unknown) => {
    if (typeof dir !== 'string') return []
    try {
      return await listFolder(resolve(dir))
    } catch {
      return null // gone or unreadable: the sidebar tells the reader
    }
  })
  ipcMain.handle('folder:search', (e, dir: unknown, query: unknown) => {
    if (typeof dir !== 'string' || typeof query !== 'string') return []
    const id = e.sender.id
    const run = (folderSearches.get(id) ?? 0) + 1
    folderSearches.set(id, run)
    return searchFolder(resolve(dir), query, () => folderSearches.get(id) === run).catch(() => [])
  })
  const sendHighlights = (path: string): void =>
    broadcast('highlights:updated', { path, list: highlights.list(path) })
  ipcMain.handle('highlights:list', (_e, path: unknown) =>
    typeof path === 'string' ? highlights.list(path) : []
  )
  ipcMain.handle('highlights:add', (e, value: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    const fields = normalizeNewHighlight(value)
    if (!path || !fields || PDF_EXT.test(path) || HTML_EXT.test(path)) return
    highlights.add(path, fields)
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
    // The section name belongs to where the reader is, not to another page.
    const elsewhere = position.page !== readingPositions.get(path)?.page
    if (existing) bookmarks.remove(existing.id)
    else bookmarks.add(path, position, !elsewhere && typeof label === 'string' ? label : '')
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
    await navigation.get(doc.id)?.open(bookmark.path)
  })
  ipcMain.handle('recent:list', () => listRecent())
  ipcMain.handle('recent:open', (e, p: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof p !== 'string') return
    return navigation.get(doc.id)?.open(resolve(p))
  })
  ipcMain.handle('recent:remove', (_e, p: string) => removeRecent(p))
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
    broadcast('recent:updated', listRecent())
  })

  ipcMain.handle('theme:get', () => themeState())
  ipcMain.handle('settings:get', (e) => {
    if (!senderDoc(e)) throw new Error('Invalid settings sender')
    return settings
  })
  ipcMain.handle('settings:update', (e, patch: unknown) => {
    if (!senderDoc(e) || !isSettingsPatch(patch)) {
      throw new Error('Invalid settings update')
    }
    return updateSettings(patch)
  })
  ipcMain.handle('theme:toggle', () => {
    toggleTheme()
    return themeState()
  })

  // The Windows tab bar: tab switching and its title bar buttons.
  ipcMain.on('tabs:ready', (e) => syncTabs(senderTabBar(e)))
  ipcMain.on('tabs:activate', (e, id: unknown) => {
    const doc = tabById(senderTabBar(e), id)
    if (doc) activateTab(doc)
  })
  ipcMain.on('tabs:close', (e, id: unknown) => {
    const doc = tabById(senderTabBar(e), id)
    // Same as Ctrl+W: a tab with a document goes home first; a home tab closes.
    if (doc) closeOrHome(doc)
  })
  ipcMain.on('settings:request', (e) => {
    if (senderDoc(e)) openSettings()
  })
  ipcMain.on('tabs:close-self', (e) => {
    const doc = senderDoc(e)
    if (doc && TABBED) closeTab(doc)
  })
  ipcMain.on('tabs:command', (e, command: unknown) => {
    const win = senderTabBar(e)
    const doc = activeDoc(win)
    if (!win || !doc) return
    if (command === 'new-tab') addTab(win)
    else if (command === 'back' || command === 'forward') navigateDocument(doc, command)
    else if (command === 'sidebar') doc.send('sidebar:toggle')
    else if (command === 'open-folder' && readyDocs.has(doc.id)) doc.send('folder:pick-request')
    else if (command === 'quick-open' && readyDocs.has(doc.id)) {
      doc.focus()
      doc.send('recent:quick-open')
    } else if (command === 'theme') toggleTheme()
    else if (command === 'settings') openSettings()
    else if (command === 'minimize') win.minimize()
    else if (command === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (command === 'close') win.close()
    // A click on the bar focuses the bar's page; give the keys back to the document
    // (arrows turn pages there). new-tab and settings focus their own tab.
    if (!['new-tab', 'settings', 'minimize', 'close'].includes(command as string))
      activeDoc(win)?.focus()
  })
  ipcMain.on('tabs:menu', (e, x: unknown, y: unknown) => {
    const win = senderTabBar(e)
    if (win && typeof x === 'number' && typeof y === 'number')
      Menu.getApplicationMenu()?.popup({ window: win, x: Math.round(x), y: Math.round(y) })
  })

  nativeTheme.on('updated', () => void broadcastTheme())
  ipcMain.on('theme:painted', (e) => notePainted(e.sender))

  app.on('activate', () => {
    if (docWindows.size === 0) createWindow()
  })
})

/** The document renderer behind an IPC message, if it came from one (not a tab bar or an HTML guest). */
function senderDoc(e: { sender: WebContents }): WebContents | undefined {
  return docWindows.has(e.sender) ? e.sender : undefined
}

/** The window whose tab bar sent an IPC message. */
function senderTabBar(e: { sender: WebContents }): BrowserWindow | undefined {
  const win = BrowserWindow.fromWebContents(e.sender)
  return win && e.sender === win.webContents && tabStrips.has(win.id) ? win : undefined
}

function tabById(win: BrowserWindow | undefined, id: unknown): WebContents | undefined {
  return win && tabStrips.get(win.id)?.views.find((view) => view.webContents.id === id)?.webContents
}

app.on('window-all-closed', () => {
  for (const w of watchers.values()) void w.close()
  watchers.clear()
  openDocs.clear()
  documentViews.clear()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => readingPositions?.flush())
app.on('will-quit', () => void clearConverted(app.getPath('temp')))
