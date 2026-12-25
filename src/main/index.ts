import { app, shell, BrowserWindow, ipcMain, nativeTheme, Menu, screen, session } from 'electron'
import type { WebContents, WebPreferences } from 'electron'
import { join, resolve } from 'path'
import { rmSync } from 'fs'
import { initUpdater } from './updater'
import { buildMenu } from './menu'
import appIcon from '../../build/icon.ico?asset'
import { showDocumentMenu, showRecentMenu } from './context-menu'
import { copyPicture } from './copy-picture'
import type {
  ContextMenuRequest,
  CopiedTable,
  DocumentViewState,
  FoldMenuState,
  HighlightMenuState,
  PaneSide,
  PanelEdges
} from '../shared/context-menu'
import { isHighlightColor } from '../shared/highlight'
import { DOCUMENT_ZOOM_STEPS } from '../shared/zoom'
import {
  EMPTY_NAVIGATION,
  isNavigationDirection,
  type NavigationDirection,
  type NavigationState
} from '../shared/navigation'
import { normalizeReadingPosition } from '../shared/reading-position'
import { OpenTabs } from './open-tabs'
import { registerDocumentInfo } from './document-info'
import { pdfPageLabels, filePasswords } from './pdf-file'
import { DocumentNavigation } from './document-navigation'
import { isCodeFile, OPEN_EXT, resolveDocumentLink } from './document-links'
import { linkPreview } from './link-preview'
import { registerSettingsResetHandler } from './settings-reset'
import { notePainted, prepareThemeSweep } from './theme-sweep'
import { clearConverted } from './convert'
import { runTabCommand } from './tab-commands'
import {
  adjustOpacity,
  applyWindowMaterial,
  broadcastTheme,
  i18n,
  initI18n,
  loadSettings,
  registerSettingsIpc,
  setClearAppearance,
  setMenuRefresh,
  setTheme,
  settings,
  startTheme,
  t,
  THEMES,
  toggleTheme,
  updateSettings
} from './app-settings'
import {
  activeDoc,
  broadcast,
  docWindows,
  documentViews,
  focusedDoc,
  HTML_EXT,
  HTML_VIEW_PARTITION,
  navigation,
  openDocs,
  PAGE_EXT,
  PDF_EXT,
  pendingFiles,
  pendingSettings,
  readyDocs,
  senderDoc,
  settingsTabs,
  TABBED,
  watchers
} from './docs'
import { followGuestScroll, followInPage, forgetGuest, pageOf, registerPageIpc } from './html-pages'
import {
  bookmarkHere,
  forgetDoc,
  listRecent,
  openLibrary,
  readingPositions,
  registerLibraryIpc,
  removeRecent,
  setRecentPinned,
  syncBookmarkHere
} from './library'
import { loadFile, openFileDialog, openInDoc } from './open-file'
import { growHome, growWindow, homeSized, saveWindow, settingBounds } from './window-frame'
import {
  activateTab,
  activeTab,
  addSleepingTab,
  addTab,
  closeTab,
  closeTabs,
  goToTab,
  hasTabs,
  initTabs,
  layoutTabs,
  pairTabs,
  paneDocs,
  paneFocused,
  senderTabBar,
  switchTab,
  syncTabs,
  tabById,
  tabbedWindows,
  tabsOf,
  unpairTabs
} from './tabs'
import { homeBounds } from './window-size'
import {
  isDocumentOutputBusy,
  isDocumentOutputWindow,
  outputDocument,
  registerDocumentOutputHandlers
} from './document-output'
import { openChat, registerAgentHandlers } from './agent'
import {
  barsOverDocument,
  checkFocusMode,
  endFocusMode,
  holdFocusMode,
  inFocusMode,
  MENU,
  registerFocusIpc,
  sendFocusMode,
  toggleFocusMode
} from './focus-mode'
import type { DocumentOutputAction } from '../shared/document-output'

// The app was called Marky; keep reading settings, recents and positions from there.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), 'marky'))
}
// Menus and update messages name the app; package.json still says marky.
app.setName('Muni')

// Native occlusion tracking can leave a tab view "hidden" after the window
// shows, painting a black document until the window is resized.
if (TABBED) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

/** Files handed to us (Finder "open with", CLI args) before the app is ready. */
const pendingOpenPaths: string[] = []
/** Where each document's card sits, by webContents id; Windows' tab bar lines up with it. */
const panelEdges = new Map<number, PanelEdges>()
/** Each document's Ask conversation title, for the tab bar. */
const chatTitles = new Map<number, string>()
const NO_EDGES: PanelEdges = { left: 0, right: 0 }

/**
 * What the tab bar lines up with: the open document's card, or with two side by side from
 * the left one's to the right one's, so the tabs stay put when the keys change sides.
 */
function barEdges(win: BrowserWindow | undefined): PanelEdges {
  if (barsOverDocument(win)) return NO_EDGES
  const active = activeDoc(win)
  const [left, right] = (win && paneDocs(win)) ?? [active, active]
  const edgesOf = (doc?: WebContents): PanelEdges => panelEdges.get(doc?.id ?? -1) ?? NO_EDGES
  return { left: edgesOf(left).left, right: edgesOf(right).right }
}

/** Whose Ask panel is under the tab bar's right end, where its title and new-chat button are. */
const chatDoc = (win: BrowserWindow | undefined): WebContents | undefined =>
  (win && paneDocs(win)?.[1]) ?? activeDoc(win)

// ─── opening files ──────────────────────────────────────────────────────────

/**
 * Cmd/Ctrl+W and a tab's close button. On Windows a tab among others just closes; the
 * last tab drops back to the home screen first, and closes the window from there. On
 * macOS a window with a file goes home first, and closes from the home screen.
 */
function closeOrHome(doc: WebContents): void {
  if (documentViews.get(doc.id)?.settingsOpen) {
    doc.send('settings:close')
    return
  }
  const path = openDocs.get(doc.id)
  const closed = path ?? pendingFiles.get(doc.id)
  if (closed) {
    closedFiles.push(closed)
    if (closedFiles.length > 20) closedFiles.shift()
  }
  const win = docWindows.get(doc)
  if (TABBED && win && tabsOf(win).length > 1) {
    closeTab(doc)
    return
  }
  if (path) {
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

function canGoToLine(doc: WebContents | undefined): boolean {
  return Boolean(doc && canFindDocument(doc) && isCodeFile(openDocs.get(doc.id) ?? ''))
}

function canOutputDocument(doc: WebContents | undefined, action: DocumentOutputAction): boolean {
  const win = doc && docWindows.get(doc)
  return Boolean(
    doc &&
    win &&
    canFindDocument(doc) &&
    !(action === 'pdf' && PDF_EXT.test(openDocs.get(doc.id) ?? '')) &&
    // Images, audio and video share the HTML path, but only its pages go to paper.
    (!HTML_EXT.test(openDocs.get(doc.id) ?? '') || pageOf(doc)) &&
    !isDocumentOutputBusy(win)
  )
}

function canCopyRegion(doc: WebContents | undefined): boolean {
  return Boolean(doc && canFindDocument(doc) && PDF_EXT.test(openDocs.get(doc.id) ?? ''))
}

function requestDocumentOutput(doc: WebContents, action: DocumentOutputAction): void {
  const path = openDocs.get(doc.id)
  const owner = docWindows.get(doc)
  if (!path || !owner || !canOutputDocument(doc, action)) return
  void outputDocument({
    owner,
    contents: doc,
    page: pageOf(doc),
    path,
    action,
    style: {
      lineSpacing: settings.lineSpacing,
      readingFont: settings.readingFont,
      textAlignment: settings.textAlignment
    },
    locale: i18n.language,
    t,
    onBusyChange: syncDocumentMenu
  })
}

function canRotatePdf(doc: WebContents | undefined): boolean {
  return canFindDocument(doc) && PDF_EXT.test(openDocs.get(doc!.id)!)
}

function navigationState(doc: WebContents | undefined): NavigationState {
  return doc && !documentViews.get(doc.id)?.settingsOpen
    ? (navigation.get(doc.id)?.state ?? EMPTY_NAVIGATION)
    : EMPTY_NAVIGATION
}

function syncDocumentMenu(): void {
  const doc = focusedDoc()
  const focusItem = Menu.getApplicationMenu()?.getMenuItemById('focus-mode')
  if (focusItem) {
    focusItem.enabled = canFindDocument(doc)
    focusItem.checked = Boolean(doc && inFocusMode(docWindows.get(doc)))
  }
  const item = Menu.getApplicationMenu()?.getMenuItemById('find-document')
  if (item) item.enabled = canFindDocument(doc)
  const print = Menu.getApplicationMenu()?.getMenuItemById('print-document')
  const exportPdf = Menu.getApplicationMenu()?.getMenuItemById('export-document-pdf')
  if (print) print.enabled = canOutputDocument(doc, 'print')
  if (exportPdf) exportPdf.enabled = canOutputDocument(doc, 'pdf')
  const rotate = Menu.getApplicationMenu()?.getMenuItemById('rotate-pdf')
  if (rotate) rotate.enabled = canRotatePdf(doc)
  const region = Menu.getApplicationMenu()?.getMenuItemById('copy-region')
  if (region) region.enabled = canCopyRegion(doc)
  const goToLine = Menu.getApplicationMenu()?.getMenuItemById('go-to-line')
  if (goToLine) goToLine.enabled = canGoToLine(doc)
  const info = Menu.getApplicationMenu()?.getMenuItemById('document-info')
  if (info) info.enabled = canFindDocument(doc)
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
  endFocusMode(focused)
  if (TABBED && focused && hasTabs(focused)) {
    const open = tabsOf(focused).find((doc) => documentViews.get(doc.id)?.settingsOpen)
    if (open) activateTab(open)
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
        // An Office file or e-book shows a page made from it, which has a path of its own.
        const inPage = guest?.getURL().split('#')[0] === link.url.split('#')[0]
        if (guest && inPage && link.hash) followInPage(doc, guest, link.hash)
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
  pdf?: { spread: boolean; continuous: boolean; zoomed: boolean },
  highlight?: HighlightMenuState,
  pdfPage?: number,
  cleanText?: string,
  folds?: FoldMenuState,
  table?: CopiedTable
): void {
  const path = openDocs.get(doc.id)
  const win = docWindows.get(doc)
  if (!path || !win || doc.isDestroyed()) return
  const view = documentViews.get(doc.id) ?? {
    zoom: 1,
    hasHeadings: false,
    hasFolder: false,
    sidebarOpen: false,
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
    view: { ...view, hasHeadings: !PDF_EXT.test(path) && view.hasHeadings },
    selectionText,
    pdf: pdf && PDF_EXT.test(path) ? { ...pdf, labels: pdfPageLabels.get(path) } : undefined,
    cleanCopy: cleanText ? { text: cleanText, first: settings.pdfCleanCopy } : undefined,
    selectAll: () => {
      if (guest) guest.selectAll()
      else doc.send('document:select-all')
    },
    link: documentLink(doc, path, href, guest),
    highlight: !HTML_EXT.test(path) || PAGE_EXT.test(path) ? highlight : undefined,
    folds,
    table,
    output:
      HTML_EXT.test(path) && !PAGE_EXT.test(path)
        ? undefined
        : (action) => requestDocumentOutput(doc, action),
    outputEnabled: canOutputDocument(doc, 'print'),
    // Images and media keep no reading position, so they take no bookmark.
    bookmark:
      HTML_EXT.test(path) && !PAGE_EXT.test(path)
        ? undefined
        : { here: bookmarkHere(doc, pdfPage), page: pdfPage },
    focusMode: { on: inFocusMode(win), toggle: () => toggleFocusMode(win) },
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
      // Likewise the theme: a new tab's first frame is already dark in the dark theme.
      ...(nativeTheme.shouldUseDarkColors ? ['--app-dark'] : []),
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
  // Windows hands focus back to the window's own page (the tab bar) on Alt+Tab, so
  // arrows, Space and shortcuts would go nowhere; give it to the open tab instead.
  win.on('focus', () => activeDoc(win)?.focus())
  win.on('resize', () => layoutTabs(win))
  win.on('maximize', () => syncTabs(win))
  win.on('unmaximize', () => syncTabs(win))
  win.on('closed', () => {
    closeTabs(win)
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

  // With two documents side by side, a click in one makes it the active tab.
  doc.on('focus', () => paneFocused(doc))

  doc.once('destroyed', () => {
    docWindows.delete(doc)
    navigation.get(id)?.clear()
    navigation.delete(id)
    readingPositions.flush()
    void watchers.get(id)?.close()
    watchers.delete(id)
    openDocs.delete(id)
    forgetGuest(id)
    forgetDoc(id)
    documentViews.delete(id)
    panelEdges.delete(id)
    paneSides.delete(id)
    secondViews.delete(id)
    chatTitles.delete(id)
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
    // Print waits for the page to be there.
    syncDocumentMenu()
    guest.on('focus', () => paneFocused(doc))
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
      // The app looks for a highlight there first, then asks for the menu.
      if (PAGE_EXT.test(path))
        doc.send('page:context-menu', {
          x: params.x,
          y: params.y,
          selectionText: params.selectionText,
          href: params.linkURL
        })
      else showDocumentContextMenu(doc, params.selectionText, params.linkURL, guest)
    })
  })
}

// ─── tabs (Windows) ─────────────────────────────────────────────────────────

// The tab strips themselves live in tabs.ts; this is what they need from here.
initTabs({
  webPreferences: (settingsTab) => webPreferences('document', settingsTab),
  startDoc: setupDoc,
  load: loadRenderer,
  windowOf: (doc) => docWindows.get(doc),
  focusedDoc,
  tabInfo: (doc) => ({
    path: docPath(doc) ?? null,
    settings: Boolean(documentViews.get(doc.id)?.settingsOpen)
  }),
  activeInfo: (doc) => ({
    navigation: navigationState(doc),
    edges: barEdges(docWindows.get(doc)),
    chatTitle: chatTitles.get(chatDoc(docWindows.get(doc))?.id ?? -1) ?? ''
  }),
  paired: (doc, side) => {
    paneSides.set(doc.id, side)
    doc.send('tabs:pane', side)
  },
  activated: syncDocumentMenu,
  changed: () => {
    checkFocusMode()
    const docs = tabbedWindows().flatMap((win) =>
      tabsOf(win).map((doc) => ({ path: docPath(doc), active: activeTab(win) === doc }))
    )
    const withFiles = docs.filter((doc): doc is typeof doc & { path: string } => Boolean(doc.path))
    openTabs?.save(
      withFiles.map((doc) => doc.path),
      withFiles.findIndex((doc) => doc.active)
    )
  }
})

/** The tabs to open again at the next start; set once this start has read them. */
let openTabs: OpenTabs | undefined

/** The document a tab shows, or will once it is opened. */
const docPath = (doc: WebContents): string | undefined =>
  openDocs.get(doc.id) ?? pendingFiles.get(doc.id)

/** Which half of the window a document has; none or null when it has all of it. */
const paneSides = new Map<number, PaneSide | null>()
/** Tabs made only to show a document a second time beside itself. */
const secondViews = new Set<number>()

/**
 * Two documents side by side: the open one with `other`, or with a second view of itself.
 * Side by side already, it ends that instead, unless `other` is a third tab.
 */
function toggleSplit(win: BrowserWindow | null | undefined, other?: WebContents): void {
  const doc = activeDoc(win)
  if (!win || !doc || !hasTabs(win)) return
  const panes = paneDocs(win)
  if (panes && (!other || panes.includes(other))) {
    const [left, right] = panes
    const copy = secondViews.delete(right.id) && docPath(right) === docPath(left)
    if (copy) activateTab(left)
    unpairTabs(win)
    if (copy) closeTab(right)
    return
  }
  if (other && other !== doc) return pairTabs(doc, other)
  const path = docPath(doc)
  if (!path || documentViews.get(doc.id)?.settingsOpen) return
  const place = tabsOf(win).indexOf(doc) + 1
  addSleepingTab(win, path, place)
  const copy = tabsOf(win)[place]
  secondViews.add(copy.id)
  pairTabs(doc, copy)
}

function showTabMenu(win: BrowserWindow, doc: WebContents): void {
  const paired = paneDocs(win)?.includes(doc)
  const active = activeDoc(win)
  const canSplit = [doc, active].every(
    (one) => one && docPath(one) && !documentViews.get(one.id)?.settingsOpen
  )
  Menu.buildFromTemplate([
    {
      label: t(paired ? 'tabs.unsplit' : doc === active ? 'menu.split' : 'tabs.splitWith'),
      enabled: paired || canSplit,
      click: () => toggleSplit(win, doc)
    },
    { type: 'separator' },
    { label: t('tabs.close'), click: () => closeOrHome(doc) }
  ]).popup({ window: win })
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
  else if (win && hasTabs(win)) addTab(win, path)
  else createWindow(path)
}

function newTab(): void {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && hasTabs(focused)) addTab(focused)
  else createWindow()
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

/** Open files picked or dropped together: the first here, the others in tabs, or windows off Windows. */
function openFiles(doc: WebContents, paths: string[]): void {
  // Among several, only what Muni can open: a folder's worth may hold anything.
  const known = paths.filter((path) => OPEN_EXT.test(path))
  const [first, ...rest] = known.length ? known : paths.slice(0, 1)
  if (!first) return
  void navigation.get(doc.id)?.open(resolve(first))
  const win = docWindows.get(doc)
  for (const path of rest)
    if (TABBED && win) addSleepingTab(win, resolve(path))
    else createWindow(resolve(path))
}

/** Open a file coming from the OS (Finder / Explorer / CLI): a window per document on macOS, a tab on Windows. */
function openExternalFile(filePath: string): void {
  let doc = emptyDoc()
  if (doc) {
    openInDoc(doc, filePath)
    activateTab(doc)
  } else if (TABBED) {
    const host = [BrowserWindow.getFocusedWindow(), ...BrowserWindow.getAllWindows()].find(
      (win) => win && hasTabs(win)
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
pendingOpenPaths.push(...process.argv.slice(1).filter((a) => OPEN_EXT.test(a)))

// single instance — route a 2nd launch's file into this process
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const files = argv.slice(1).filter((a) => OPEN_EXT.test(a))
    files.forEach(openExternalFile)
    if (!files.length) {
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
      canRotatePdf,
      canGoToLine,
      canOutputDocument,
      canCopyRegion,
      requestDocumentOutput,
      navigateDocument,
      openFileDialog: (doc) => openFileDialog(doc, openFiles),
      openSettings,
      closeOrHome,
      createWindow,
      toggleSplit: () => toggleSplit(BrowserWindow.getFocusedWindow()),
      toggleFocusMode: () => toggleFocusMode(BrowserWindow.getFocusedWindow()),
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
  try {
    rmSync(join(app.getPath('temp'), 'marky-preview'), { recursive: true, force: true })
  } catch {
    // Another program holds a file in it: the next start sweeps again.
  }
  openLibrary(app.getPath('userData'))
  initI18n()
  startTheme()
  setMenuRefresh(() => {
    rebuildMenu()
    syncDocumentMenu()
  })
  rebuildMenu()
  registerDocumentOutputHandlers()
  registerAgentHandlers()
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

  const launched = pendingOpenPaths.splice(0)
  if (TABBED) {
    const store = new OpenTabs(join(app.getPath('userData'), 'open-tabs.json'))
    const last = store.read()
    const files = [...new Set([...last.paths, ...launched.map((path) => resolve(path))])]
    const active = launched.length ? files.indexOf(resolve(launched.at(-1)!)) : last.active
    const win = docWindows.get(createWindow(files[active]))
    if (win)
      files.forEach((path, index) => {
        if (index !== active) addSleepingTab(win, path, index)
      })
    openTabs = store
  } else {
    createWindow(launched[0])
    launched.slice(1).forEach(openExternalFile)
  }

  // The renderer calls this once its IPC listeners are attached; anything
  // queued for that window (Finder / CLI launch) goes out now.
  ipcMain.handle('renderer:ready', (e) => {
    const doc = senderDoc(e)
    if (!doc) return
    readyDocs.add(doc.id)
    // Also covers a renderer reload or a language change while it was loading.
    doc.send('locale:updated', i18n.language)
    const side = paneSides.get(doc.id)
    if (side) doc.send('tabs:pane', side)
    sendFocusMode(doc)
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

  ipcMain.on('files:open', (e, paths: unknown) => {
    const doc = senderDoc(e)
    if (doc && Array.isArray(paths))
      openFiles(
        doc,
        paths.filter((path) => typeof path === 'string' && path)
      )
  })
  ipcMain.on('pdf:password', (e, path: unknown, password: unknown) => {
    const doc = senderDoc(e)
    if (doc && typeof path === 'string' && openDocs.get(doc.id) === path)
      if (typeof password === 'string') filePasswords.set(path, password)
  })

  ipcMain.on('document:unlock', (e, path: unknown, password: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof path !== 'string' || openDocs.get(doc.id) !== path) return
    if (typeof password !== 'string') return
    filePasswords.set(path, password)
    void navigation.get(doc.id)?.open(path)
  })

  ipcMain.handle('document:open-link', (e, href: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof href !== 'string') return
    const path = openDocs.get(doc.id)
    if (path && !documentViews.get(doc.id)?.settingsOpen) documentLink(doc, path, href)?.open?.()
  })
  ipcMain.handle('document:preview-link', (e, href: unknown) => {
    const doc = senderDoc(e)
    const path = doc && openDocs.get(doc.id)
    return path && typeof href === 'string' ? linkPreview(path, href) : null
  })
  ipcMain.on('navigation:jump', (e, path: unknown, from: unknown) => {
    const doc = senderDoc(e)
    const position = normalizeReadingPosition(from)
    if (doc && position && typeof path === 'string' && openDocs.get(doc.id) === path)
      navigation.get(doc.id)?.jump(path, position)
  })
  ipcMain.handle('navigation:move', (e, direction: unknown) => {
    const doc = senderDoc(e)
    if (doc && isNavigationDirection(direction)) navigateDocument(doc, direction)
  })

  ipcMain.handle('dialog:open', async (e) => {
    const doc = senderDoc(e)
    if (doc) await openFileDialog(doc, openFiles)
  })

  ipcMain.on('window:grow', (e) => {
    const doc = senderDoc(e)
    if (doc) growWindow(doc)
  })
  // Straight to the tab bar, not through the view-state report and syncTabs, so the
  // tabs start sliding as close as possible to the sidebar below them.
  ipcMain.on('document:panel-edges', (e, edges: PanelEdges, startedAt: unknown) => {
    const doc = senderDoc(e)
    if (
      !doc ||
      !edges ||
      !Number.isFinite(edges.left) ||
      !Number.isFinite(edges.right) ||
      (startedAt !== null && (typeof startedAt !== 'number' || !Number.isFinite(startedAt)))
    )
      return
    const clean = { left: edges.left, right: edges.right }
    panelEdges.set(doc.id, clean)
    const win = docWindows.get(doc)
    if (TABBED && win && (activeDoc(win) === doc || paneDocs(win)?.includes(doc)))
      win.webContents.send('tabs:panel-edges', barEdges(win), startedAt)
  })
  ipcMain.on('document:chat-title', (e, title: unknown) => {
    const doc = senderDoc(e)
    if (!doc || typeof title !== 'string' || chatTitles.get(doc.id) === title) return
    chatTitles.set(doc.id, title.slice(0, 200))
    syncTabs(docWindows.get(doc))
  })
  ipcMain.on('document:view-state', (e, state: DocumentViewState) => {
    const doc = senderDoc(e)
    if (!doc || !state) return
    if (
      !DOCUMENT_ZOOM_STEPS.includes(state.zoom) ||
      typeof state.hasHeadings !== 'boolean' ||
      typeof state.hasFolder !== 'boolean' ||
      typeof state.sidebarOpen !== 'boolean' ||
      typeof state.settingsOpen !== 'boolean' ||
      typeof state.pdfSpread !== 'boolean'
    ) {
      return
    }
    documentViews.set(doc.id, state)
    syncBookmarkHere(doc)
    syncDocumentMenu()
    syncTabs(docWindows.get(doc))
    checkFocusMode()
  })

  ipcMain.on('context-menu:show', (e, request: ContextMenuRequest) => {
    const doc = senderDoc(e)
    const win = doc && docWindows.get(doc)
    if (!doc || !win || !request) return
    if (
      request.type === 'document' &&
      typeof request.selectionText === 'string' &&
      (request.cleanText === undefined || typeof request.cleanText === 'string') &&
      (request.href === undefined || typeof request.href === 'string') &&
      (request.pdfSpread === undefined || typeof request.pdfSpread === 'boolean') &&
      (request.pdfContinuous === undefined || typeof request.pdfContinuous === 'boolean') &&
      (request.pdfZoomed === undefined || typeof request.pdfZoomed === 'boolean') &&
      (request.pdfPage === undefined || Number.isSafeInteger(request.pdfPage)) &&
      (request.highlight === undefined ||
        (typeof request.highlight.canAdd === 'boolean' &&
          typeof request.highlight.canRemove === 'boolean' &&
          isHighlightColor(request.highlight.color))) &&
      (request.folds === undefined ||
        (typeof request.folds.canFold === 'boolean' &&
          typeof request.folds.canUnfold === 'boolean')) &&
      (request.table === undefined ||
        (typeof request.table.html === 'string' && typeof request.table.text === 'string'))
    ) {
      showDocumentContextMenu(
        doc,
        request.selectionText,
        request.href,
        pageOf(doc),
        request.pdfSpread === undefined
          ? undefined
          : {
              spread: request.pdfSpread,
              continuous: request.pdfContinuous !== false,
              zoomed: request.pdfZoomed === true
            },
        request.highlight,
        request.pdfPage,
        request.cleanText,
        request.folds,
        request.table && { html: request.table.html, text: request.table.text }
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

  ipcMain.handle('picture:copy', (e, png: unknown) => Boolean(senderDoc(e)) && copyPicture(png))

  registerLibraryIpc()
  registerPageIpc()
  registerDocumentInfo()
  registerSettingsIpc()
  registerFocusIpc((win) => {
    syncDocumentMenu()
    if (TABBED) win.webContents.send('tabs:panel-edges', barEdges(win), null)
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
    const ready = readyDocs.has(doc.id)
    runTabCommand(command, {
      newTab: () => addTab(win),
      navigate: (direction) => navigateDocument(doc, direction),
      toggleSidebar: () => doc.send('sidebar:toggle'),
      toggleAgent: () => doc.send('agent:toggle'),
      toggleSplit: () => toggleSplit(win),
      pickFolder: () => ready && doc.send('folder:pick-request'),
      quickOpen: () => ready && doc.send('recent:quick-open'),
      toggleTheme,
      openSettings,
      minimize: () => win.minimize(),
      toggleMaximize: () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
      close: () => win.close(),
      focusDocument: () => activeDoc(win)?.focus()
    })
  })
  // The Ask panel's title and new-chat button: in the tab bar on Windows, else in the page.
  ipcMain.on('agent:new-chat', (e) => {
    const doc = senderDoc(e) ?? chatDoc(senderTabBar(e))
    if (doc) openChat(doc)
  })
  // The menu itself is the panel's: a page can't draw outside the 40px tab bar.
  ipcMain.on('agent:chat-menu', (e) => {
    const doc = senderDoc(e) ?? chatDoc(senderTabBar(e))
    doc?.focus()
    doc?.send('agent:chat-menu')
  })
  ipcMain.on('tabs:context', (e, id: unknown) => {
    const win = senderTabBar(e)
    const doc = tabById(win, id)
    if (win && doc) showTabMenu(win, doc)
  })
  ipcMain.on('tabs:menu', (e, x: unknown, y: unknown) => {
    const win = senderTabBar(e)
    if (!win || typeof x !== 'number' || typeof y !== 'number') return
    holdFocusMode(win, MENU, true)
    Menu.getApplicationMenu()?.popup({
      window: win,
      x: Math.round(x),
      y: Math.round(y),
      callback: () => holdFocusMode(win, MENU, false)
    })
  })

  nativeTheme.on('updated', () => void broadcastTheme())
  ipcMain.on('theme:painted', (e) => notePainted(e.sender))

  app.on('activate', () => {
    if (docWindows.size === 0) createWindow()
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
app.on('will-quit', () => void clearConverted(app.getPath('temp')))
