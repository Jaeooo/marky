import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  nativeTheme,
  Menu,
  screen,
  session
} from 'electron'
import type { MenuItemConstructorOptions, WebContents } from 'electron'
import { join, resolve } from 'path'
import { readFile, stat } from 'fs/promises'
import { readFileSync, writeFileSync } from 'fs'
import { pathToFileURL } from 'url'
import { watch, type FSWatcher } from 'chokidar'
import { check as checkForUpdates, initUpdater } from './updater'
import { createI18n, resolveAppLanguage } from '../shared/i18n'
import { showDocumentMenu, showRecentMenu } from './context-menu'
import type { ContextMenuRequest, DocumentViewState } from '../shared/context-menu'
import { DOCUMENT_ZOOM_STEPS } from '../shared/zoom'
import { SHORTCUTS } from '../shared/shortcuts'
import {
  EMPTY_NAVIGATION,
  isNavigationDirection,
  type NavigationDirection
} from '../shared/navigation'
import { DocumentNavigation, type NavigationTarget } from './document-navigation'
import { OPEN_EXT, resolveDocumentLink } from './document-links'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'
import { ReadingPositions } from './reading-positions'
import { isCompletePdf } from './pdf-file'
import { RecentFiles } from './recent-files'
import { registerSettingsResetHandler } from './settings-reset'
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
  CLEAR_APPEARANCES,
  OPACITY_STEP,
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
const HTML_EXT = /\.html?$/i

/** Session partition the sandboxed HTML <webview> renders under. Not
 * "persist:"-prefixed, so it's in-memory only and gone when the app quits —
 * opened HTML files get no cookies/storage that outlive the window. */
const HTML_VIEW_PARTITION = 'html-viewer'

/** One markdown/text/PDF file watcher per window, keyed by BrowserWindow id. */
const watchers = new Map<number, FSWatcher>()
/** The open document path, owned by main, for each window. */
const openDocs = new Map<number, string>()
const documentViews = new Map<number, DocumentViewState>()
const navigation = new Map<number, DocumentNavigation>()
/** Files handed to us (Finder "open with", CLI args) before the app is ready. */
const pendingOpenPaths: string[] = []
let readingPositions: ReadingPositions

// ─── settings (theme, transparency) ─────────────────────────────────────────

let settingsFilePath = ''
let settings: AppSettings = { ...DEFAULT_SETTINGS }

function loadSettings(): void {
  settingsFilePath = join(app.getPath('userData'), 'settings.json')
  try {
    settings = normalizeSettings(JSON.parse(readFileSync(settingsFilePath, 'utf-8')))
  } catch {
    /* first run, or unreadable — keep the defaults */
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
function applyWindowMaterial(win: BrowserWindow): void {
  if (isDocumentOutputWindow(win)) return
  const clear = settings.theme === 'clear'
  if (process.platform === 'darwin') {
    win.setVibrancy(clear ? 'under-window' : null)
  } else if (process.platform === 'win32') {
    win.setBackgroundMaterial(clear ? 'acrylic' : 'none')
  }
}

/** Push the current theme to the OS, every window's chrome, and the menu. */
function applyTheme(): void {
  nativeTheme.themeSource = settings.theme === 'clear' ? settings.clearAppearance : settings.theme
  for (const win of BrowserWindow.getAllWindows()) applyWindowMaterial(win)
  broadcast('theme:updated', themeState())
  Menu.setApplicationMenu(buildMenu())
  syncDocumentMenu()
}

function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const next = normalizeSettings({ ...settings, ...patch })
  // Commit only after saving succeeds, so the page can report a save failure.
  writeFileSync(settingsFilePath, JSON.stringify(next, null, 2))
  const previous = settings
  settings = next
  if (next.language !== previous.language) {
    void i18n.changeLanguage(settingsLanguage())
    broadcast('locale:updated', i18n.language)
    Menu.setApplicationMenu(buildMenu())
    syncDocumentMenu()
  }
  if (next.theme !== previous.theme || next.clearAppearance !== previous.clearAppearance)
    applyTheme()
  else if (next.opacity !== previous.opacity) broadcast('theme:updated', themeState())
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
  for (const win of BrowserWindow.getAllWindows()) {
    if (!isDocumentOutputWindow(win)) win.webContents.send(channel, payload)
  }
}

function watchFile(win: BrowserWindow, filePath: string): void {
  void watchers.get(win.id)?.close()
  const pdf = PDF_EXT.test(filePath)
  // Copy tools such as scp write a PDF in chunks: reload once its size settles.
  const watcher = watch(filePath, {
    ignoreInitial: true,
    awaitWriteFinish: pdf && { stabilityThreshold: 1000 }
  })
  const reload = async (): Promise<void> => {
    try {
      if (pdf) {
        const data = await readFile(filePath)
        // A write that stalled past the threshold is still partial: the next event brings the rest.
        if (isCompletePdf(data) && !win.isDestroyed())
          win.webContents.send('file:changed-pdf', { path: filePath, data })
        return
      }
      const content = await readFile(filePath, 'utf-8')
      if (!win.isDestroyed()) win.webContents.send('file:changed', { path: filePath, content })
    } catch {
      /* file briefly unavailable during save — ignore */
    }
  }
  // Replace-by-rename arrives as unlink then add (or change, depending on the platform).
  watcher.on('change', reload).on('add', reload)
  watchers.set(win.id, watcher)
}

// ─── opening files ──────────────────────────────────────────────────────────

/**
 * Windows whose renderer has registered its IPC listeners, and files waiting
 * for that to happen. `webContents.send` drops messages that arrive before
 * the renderer is listening, which is why a cold-start open used to land on
 * the home screen until the file was opened a second time.
 */
const readyWindows = new Set<number>()
const pendingFiles = new Map<number, string>()
const pendingSettings = new Set<number>()

/** Open a file in a window now, or as soon as its renderer is listening. */
function openInWindow(win: BrowserWindow, filePath: string): void {
  if (readyWindows.has(win.id)) void navigation.get(win.id)?.open(resolve(filePath))
  else pendingFiles.set(win.id, filePath)
}

async function loadFile(
  win: BrowserWindow,
  target: NavigationTarget,
  isCurrent: () => boolean
): Promise<{ position?: ReadingPosition } | null> {
  const filePath = target.path
  try {
    if (PDF_EXT.test(filePath)) {
      const data = await readFile(filePath)
      if (!isCurrent() || win.isDestroyed()) return null
      const position = target.position ??
        readingPositions.get(filePath) ?? {
          zoom: settings.defaultZoom,
          scrollTop: 0,
          scrollLeft: 0,
          page: 1
        }
      openDocs.set(win.id, filePath)
      win.webContents.send('file:opened-pdf', {
        path: filePath,
        data,
        position
      })
      watchFile(win, filePath)
      addRecent(filePath)
      return { position }
    }

    if (HTML_EXT.test(filePath)) {
      if (!(await stat(filePath)).isFile()) throw new Error('Not a file')
      if (!isCurrent() || win.isDestroyed()) return null
      void watchers.get(win.id)?.close()
      watchers.delete(win.id)
      win.webContents.send('file:opened-html', {
        path: filePath,
        url: pathToFileURL(filePath).href + (target.hash ?? '')
      })
      openDocs.set(win.id, filePath)
      addRecent(filePath)
      return {}
    }

    const content = await readFile(filePath, 'utf-8')
    if (!isCurrent() || win.isDestroyed()) return null
    const position = target.position ??
      readingPositions.get(filePath) ?? {
        zoom: settings.defaultZoom,
        scrollTop: 0,
        scrollLeft: 0
      }
    openDocs.set(win.id, filePath)
    win.webContents.send('file:opened', {
      path: filePath,
      content,
      baseUrl: pathToFileURL(filePath).href,
      position,
      // A new link targets its fragment; back/forward restores that visit's position.
      hash: target.position ? undefined : target.hash
    })
    watchFile(win, filePath)
    addRecent(filePath)
    return { position }
  } catch (err) {
    if (isCurrent() && !win.isDestroyed())
      dialog.showErrorBox(t('dialog.openFailedTitle'), String(err))
    return null
  }
}

async function openFileDialog(win: BrowserWindow): Promise<void> {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    // The first filter is the one the dialog starts with: show every openable document.
    filters: [
      {
        name: 'Documents',
        extensions: ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'txt', 'pdf', 'html', 'htm']
      },
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'mdx'] },
      { name: 'PDF', extensions: ['pdf'] },
      { name: 'HTML', extensions: ['html', 'htm'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  })
  if (!canceled && filePaths[0]) await navigation.get(win.id)?.open(resolve(filePaths[0]))
}

/**
 * Cmd/Ctrl+W: if the window has a file open, close the document and drop
 * back to the home screen (recent files) — keep the window itself around.
 * Only close the actual OS window once it's already at the home screen.
 */
function closeOrHome(win: BrowserWindow): void {
  if (documentViews.get(win.id)?.settingsOpen) {
    win.webContents.send('settings:close')
    return
  }
  if (openDocs.has(win.id)) {
    navigation.get(win.id)?.clear()
    void watchers.get(win.id)?.close()
    watchers.delete(win.id)
    openDocs.delete(win.id)
    win.webContents.send('file:closed')
  } else {
    win.close()
  }
}

function toggleTheme(): void {
  const appearance = nativeTheme.shouldUseDarkColors ? 'light' : 'dark'
  if (settings.theme === 'clear') setClearAppearance(appearance)
  else setTheme(appearance)
}

function focusedOrNewWindow(): BrowserWindow {
  const focused = BrowserWindow.getFocusedWindow()
  return (
    (focused && !isDocumentOutputWindow(focused) ? focused : undefined) ??
    BrowserWindow.getAllWindows().find((win) => !isDocumentOutputWindow(win)) ??
    createWindow()
  )
}

function canFindDocument(win: BrowserWindow | null): boolean {
  if (!win) return false
  const path = openDocs.get(win.id)
  return Boolean(path && !documentViews.get(win.id)?.settingsOpen)
}

function canOutputDocument(win: BrowserWindow | null): boolean {
  return Boolean(
    win &&
    canFindDocument(win) &&
    !PDF_EXT.test(openDocs.get(win.id) ?? '') &&
    !HTML_EXT.test(openDocs.get(win.id) ?? '') &&
    !isDocumentOutputBusy(win)
  )
}

function requestDocumentOutput(win: BrowserWindow, action: DocumentOutputAction): void {
  const path = openDocs.get(win.id)
  if (!path || !canOutputDocument(win)) return
  void outputDocument({
    owner: win,
    path,
    action,
    lineSpacing: settings.lineSpacing,
    locale: i18n.language,
    t,
    onBusyChange: syncDocumentMenu
  })
}

function syncDocumentMenu(): void {
  const item = Menu.getApplicationMenu()?.getMenuItemById('find-document')
  if (item) item.enabled = canFindDocument(BrowserWindow.getFocusedWindow())
  for (const id of ['print-document', 'export-document-pdf']) {
    const outputItem = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (outputItem) outputItem.enabled = canOutputDocument(BrowserWindow.getFocusedWindow())
  }
  const win = BrowserWindow.getFocusedWindow()
  const state =
    win && !documentViews.get(win.id)?.settingsOpen
      ? (navigation.get(win.id)?.state ?? EMPTY_NAVIGATION)
      : EMPTY_NAVIGATION
  const back = Menu.getApplicationMenu()?.getMenuItemById('navigate-back')
  const forward = Menu.getApplicationMenu()?.getMenuItemById('navigate-forward')
  if (back) back.enabled = state.canGoBack
  if (forward) forward.enabled = state.canGoForward
}

function navigateDocument(win: BrowserWindow, direction: NavigationDirection): void {
  if (!documentViews.get(win.id)?.settingsOpen) void navigation.get(win.id)?.move(direction)
}

function openSettings(): void {
  const win = focusedOrNewWindow()
  if (!readyWindows.has(win.id)) {
    pendingSettings.add(win.id)
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('settings:open')
}

/** Resolve Markdown's relative links against the document, not the app's URL. */
function documentLink(
  win: BrowserWindow,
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
        else void navigation.get(win.id)?.open(link.path, link.hash)
      }
    }
  return { url: link.url }
}

function showDocumentContextMenu(
  win: BrowserWindow,
  selectionText: string,
  href?: string,
  guest?: WebContents
): void {
  const path = openDocs.get(win.id)
  if (!path || win.isDestroyed()) return
  const view = documentViews.get(win.id) ?? {
    zoom: 1,
    hasHeadings: false,
    sidebarOpen: false,
    settingsOpen: false
  }
  if (view.settingsOpen) return
  showDocumentMenu({
    window: win,
    path,
    t,
    view: { ...view, hasHeadings: !PDF_EXT.test(path) && !HTML_EXT.test(path) && view.hasHeadings },
    selectionText,
    selectAll: () => {
      if (guest) guest.selectAll()
      else win.webContents.send('document:select-all')
    },
    link: documentLink(win, path, href, guest),
    output:
      !PDF_EXT.test(path) && !HTML_EXT.test(path)
        ? (action) => requestDocumentOutput(win, action)
        : undefined,
    outputEnabled: canOutputDocument(win),
    close: () => closeOrHome(win)
  })
}

function createWindow(filePath?: string): BrowserWindow {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(1200, Math.max(480, width - 64)),
    height: Math.min(820, Math.max(360, height - 64)),
    minWidth: 480,
    minHeight: 360,
    show: false,
    autoHideMenuBar: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // No `transparent: true` — it cancels out vibrancy on macOS. The window
    // stays a normal one; the clear theme swaps its content view for a
    // blurred material and the renderer paints over it with alpha.
    backgroundColor: '#00000000',
    vibrancy:
      settings.theme === 'clear' && process.platform === 'darwin' ? 'under-window' : undefined,
    visualEffectState: 'followWindow',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      webviewTag: true,
      // Read back in the preload script, so the renderer has the language
      // before its first paint and never flashes the wrong one.
      additionalArguments: [`--app-locale=${i18n.language}`]
    }
  })

  navigation.set(
    win.id,
    new DocumentNavigation(
      (target, isCurrent) => loadFile(win, target, isCurrent),
      (state) => {
        if (!win.isDestroyed()) win.webContents.send('navigation:updated', state)
        syncDocumentMenu()
      }
    )
  )
  if (filePath) pendingFiles.set(win.id, filePath)

  applyWindowMaterial(win)

  win.once('ready-to-show', () => win.show())
  win.on('focus', syncDocumentMenu)

  // Intercept only keys sent to this PDF renderer. Native dialogs and
  // Renderer dispatch preserves editable fields (including PDF search) and
  // restricts the document selection to the currently rendered page.
  win.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      input.key.toLowerCase() === 'a' &&
      (process.platform === 'darwin' ? input.meta : input.control) &&
      !input.shift &&
      !input.alt &&
      PDF_EXT.test(openDocs.get(win.id) ?? '') &&
      !documentViews.get(win.id)?.settingsOpen
    ) {
      event.preventDefault()
      win.webContents.send('document:select-all')
    }
  })

  win.on('closed', () => {
    navigation.get(win.id)?.clear()
    navigation.delete(win.id)
    readingPositions.flush()
    void watchers.get(win.id)?.close()
    watchers.delete(win.id)
    openDocs.delete(win.id)
    documentViews.delete(win.id)
    readyWindows.delete(win.id)
    pendingFiles.delete(win.id)
    pendingSettings.delete(win.id)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    const path = openDocs.get(win.id)
    if (path) documentLink(win, path, url)?.open?.()
    return { action: 'deny' }
  })
  // The React app stays loaded; source links are dispatched through the file API.
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // Lock down the HTML <webview>'s guest regardless of what the renderer
  // requests — the renderer is our own code, but this is the real security
  // boundary against a malicious document opened inside it.
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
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

  win.webContents.on('did-attach-webview', (_event, guest) => {
    // Guest key events do not bubble into App, where the floating panel lives.
    guest.on('before-input-event', (_e, input) => {
      if (
        input.type === 'keyDown' &&
        input.key === 'Escape' &&
        !input.meta &&
        !input.control &&
        !input.alt &&
        canFindDocument(win) &&
        HTML_EXT.test(openDocs.get(win.id) ?? '')
      )
        win.webContents.send('document:find-close')
    })
    guest.on('context-menu', (_e, params) => {
      const path = openDocs.get(win.id)
      if (!path || !HTML_EXT.test(path)) return
      showDocumentContextMenu(win, params.selectionText, params.linkURL, guest)
    })
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

/** A window showing the home screen with no document on the way to it. */
function emptyWindow(): BrowserWindow | undefined {
  const isEmpty = (w: BrowserWindow): boolean =>
    !isDocumentOutputWindow(w) && !openDocs.has(w.id) && !pendingFiles.has(w.id)
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && isEmpty(focused)) return focused
  // On a cold start nothing is focused yet, so also take the window that
  // whenReady() just created — otherwise it stays behind on the home screen.
  return BrowserWindow.getAllWindows().find(isEmpty)
}

/** Open a file coming from the OS (Finder / CLI) — one window per document. */
function openExternalFile(filePath: string): void {
  const reusable = emptyWindow()
  if (!reusable) {
    createWindow(filePath)
    return
  }
  // The reused window may be minimised or sitting behind another one; the
  // file has to end up somewhere the user can actually see it.
  if (reusable.isMinimized()) reusable.restore()
  reusable.show()
  reusable.focus()
  openInWindow(reusable, filePath)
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

function buildMenu(): Menu {
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              {
                label: t('settings.menu'),
                accelerator: SHORTCUTS.settings,
                click: openSettings
              },
              { type: 'separator' as const },
              {
                label: t('menu.checkForUpdates'),
                click: () => void checkForUpdates(true)
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: t('menu.file'),
      submenu: [
        ...(!isMac
          ? [
              {
                label: t('settings.menu'),
                accelerator: SHORTCUTS.settings,
                click: openSettings
              },
              { type: 'separator' as const }
            ]
          : []),
        {
          label: t('menu.newWindow'),
          accelerator: SHORTCUTS.newWindow,
          click: () => createWindow()
        },
        {
          label: t('menu.open'),
          accelerator: SHORTCUTS.open,
          click: () => openFileDialog(focusedOrNewWindow())
        },
        {
          label: t('quickOpen.title'),
          accelerator: SHORTCUTS.quickOpen,
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win && readyWindows.has(win.id) && !isDocumentOutputWindow(win))
              win.webContents.send('recent:quick-open')
          }
        },
        { type: 'separator' },
        {
          id: 'print-document',
          label: t('output.print'),
          accelerator: SHORTCUTS.print,
          enabled: canOutputDocument(BrowserWindow.getFocusedWindow()),
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win) requestDocumentOutput(win, 'print')
          }
        },
        {
          id: 'export-document-pdf',
          label: t('output.exportPdf'),
          enabled: canOutputDocument(BrowserWindow.getFocusedWindow()),
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win) requestDocumentOutput(win, 'pdf')
          }
        },
        { type: 'separator' },
        {
          label: t('menu.close'),
          accelerator: SHORTCUTS.close,
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win) closeOrHome(win)
          }
        },
        ...(isMac
          ? []
          : [{ type: 'separator' as const }, { role: 'quit' as const, label: t('menu.exit') }])
      ]
    },
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          id: 'find-document',
          label: t('search.title'),
          accelerator: SHORTCUTS.find,
          enabled: canFindDocument(BrowserWindow.getFocusedWindow()),
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win && canFindDocument(win)) win.webContents.send('document:find')
          }
        }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          id: 'navigate-back',
          label: t('navigation.back'),
          accelerator: SHORTCUTS.back,
          enabled: false,
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win) navigateDocument(win, 'back')
          }
        },
        {
          id: 'navigate-forward',
          label: t('navigation.forward'),
          accelerator: SHORTCUTS.forward,
          enabled: false,
          click: () => {
            const win = BrowserWindow.getFocusedWindow()
            if (win) navigateDocument(win, 'forward')
          }
        },
        { type: 'separator' },
        {
          label: t('menu.toggleSidebar'),
          accelerator: SHORTCUTS.sidebar,
          click: () => BrowserWindow.getFocusedWindow()?.webContents.send('sidebar:toggle')
        },
        {
          label: t('menu.toggleTheme'),
          accelerator: SHORTCUTS.theme,
          click: () => toggleTheme()
        },
        {
          label: t('menu.theme'),
          submenu: THEME_MODES.map((mode) => ({
            label: t(`menu.themeMode.${mode}`),
            type: 'radio' as const,
            checked: settings.theme === mode,
            click: () => setTheme(mode)
          }))
        },
        {
          label: t('settings.clearAppearance'),
          enabled: settings.theme === 'clear',
          submenu: CLEAR_APPEARANCES.map((appearance) => ({
            label: t(`settings.themes.${appearance}`),
            type: 'radio' as const,
            checked: settings.clearAppearance === appearance,
            click: () => setClearAppearance(appearance)
          }))
        },
        {
          label: t('menu.moreTransparent'),
          accelerator: SHORTCUTS.moreTransparent,
          enabled: settings.theme === 'clear',
          click: () => adjustOpacity(-OPACITY_STEP)
        },
        {
          label: t('menu.lessTransparent'),
          accelerator: SHORTCUTS.lessTransparent,
          enabled: settings.theme === 'clear',
          click: () => adjustOpacity(OPACITY_STEP)
        },
        { type: 'separator' },
        {
          label: t('viewer.zoomReset'),
          accelerator: SHORTCUTS.zoomReset,
          click: () => BrowserWindow.getFocusedWindow()?.webContents.send('document:zoom', 'reset')
        },
        {
          label: t('viewer.zoomIn'),
          accelerator: SHORTCUTS.zoomIn,
          click: () => BrowserWindow.getFocusedWindow()?.webContents.send('document:zoom', 'in')
        },
        {
          label: t('viewer.zoomOut'),
          accelerator: SHORTCUTS.zoomOut,
          click: () => BrowserWindow.getFocusedWindow()?.webContents.send('document:zoom', 'out')
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])
      ]
    },
    {
      label: t('menu.window'),
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }, { role: 'close' }]
    },
    ...(isMac
      ? []
      : [
          {
            label: t('menu.help'),
            submenu: [
              {
                label: t('menu.checkForUpdates'),
                click: (): void => void checkForUpdates(true)
              }
            ]
          }
        ])
  ]

  return Menu.buildFromTemplate(template)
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
  recentFiles = new RecentFiles(join(app.getPath('userData'), 'recent.json'))
  readingPositions = new ReadingPositions(join(app.getPath('userData'), 'reading-positions.json'))
  initI18n()
  nativeTheme.themeSource =
    settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : 'system'
  Menu.setApplicationMenu(buildMenu())
  registerDocumentOutputHandlers()
  registerSettingsResetHandler({ updateSettings, broadcast, t })

  initUpdater(t)

  session.fromPartition(HTML_VIEW_PARTITION).webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !/^(file|data|blob|about):/i.test(details.url) })
  })

  if (pendingOpenPaths.length > 0) {
    pendingOpenPaths.splice(0).forEach((p) => createWindow(p))
  } else {
    createWindow()
  }

  // The renderer calls this once its IPC listeners are attached; anything
  // queued for that window (Finder / CLI launch) goes out now.
  ipcMain.handle('renderer:ready', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    readyWindows.add(win.id)
    // Also covers a renderer reload or a language change while it was loading.
    win.webContents.send('locale:updated', i18n.language)
    const queued = pendingFiles.get(win.id)
    if (queued !== undefined) {
      pendingFiles.delete(win.id)
      openInWindow(win, queued)
    }
    win.webContents.send('navigation:updated', navigation.get(win.id)?.state ?? EMPTY_NAVIGATION)
    if (pendingSettings.delete(win.id)) win.webContents.send('settings:open')
  })

  ipcMain.handle('file:open', async (e, p: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win && e.sender === win.webContents && typeof p === 'string')
      await navigation.get(win.id)?.open(resolve(p))
  })

  ipcMain.handle('document:open-link', (e, href: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents || typeof href !== 'string') return
    const path = openDocs.get(win.id)
    if (path && !documentViews.get(win.id)?.settingsOpen) documentLink(win, path, href)?.open?.()
  })
  ipcMain.handle('navigation:move', (e, direction: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win && e.sender === win.webContents && isNavigationDirection(direction))
      navigateDocument(win, direction)
  })

  ipcMain.handle('dialog:open', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) await openFileDialog(win)
  })

  ipcMain.on('document:view-state', (e, state: DocumentViewState) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents || !state) return
    if (
      !DOCUMENT_ZOOM_STEPS.includes(state.zoom) ||
      typeof state.hasHeadings !== 'boolean' ||
      typeof state.sidebarOpen !== 'boolean' ||
      typeof state.settingsOpen !== 'boolean'
    ) {
      return
    }
    documentViews.set(win.id, state)
    syncDocumentMenu()
  })

  ipcMain.on('reading:save', (e, path: string, value: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (
      typeof path !== 'string' ||
      !win ||
      e.sender !== win.webContents ||
      openDocs.get(win.id) !== path ||
      HTML_EXT.test(path)
    )
      return
    const position = normalizeReadingPosition(value)
    if (position && Boolean(position.page) === PDF_EXT.test(path)) {
      readingPositions.set(path, position)
      navigation.get(win.id)?.updatePosition(path, position)
    }
  })

  ipcMain.on('context-menu:show', (e, request: ContextMenuRequest) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents || !request) return
    if (
      request.type === 'document' &&
      typeof request.selectionText === 'string' &&
      (request.href === undefined || typeof request.href === 'string')
    ) {
      showDocumentContextMenu(win, request.selectionText, request.href)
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
        open: () => openInWindow(win, path),
        remove: () => removeRecent(path)
      })
    }
  })

  ipcMain.handle('recent:list', () => listRecent())
  ipcMain.handle('recent:open', (e, p: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents || typeof p !== 'string') return
    return navigation.get(win.id)?.open(resolve(p))
  })
  ipcMain.handle('recent:remove', (_e, p: string) => removeRecent(p))
  ipcMain.handle('recent:set-pinned', (e, path: unknown, pinned: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (
      !win ||
      e.sender !== win.webContents ||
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
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents) throw new Error('Invalid settings sender')
    return settings
  })
  ipcMain.handle('settings:update', (e, patch: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || e.sender !== win.webContents || !isSettingsPatch(patch)) {
      throw new Error('Invalid settings update')
    }
    return updateSettings(patch)
  })
  ipcMain.handle('theme:toggle', () => {
    toggleTheme()
    return themeState()
  })

  nativeTheme.on('updated', () => broadcast('theme:updated', themeState()))

  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().some((win) => !isDocumentOutputWindow(win))) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const w of watchers.values()) void w.close()
  watchers.clear()
  openDocs.clear()
  documentViews.clear()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => readingPositions?.flush())
