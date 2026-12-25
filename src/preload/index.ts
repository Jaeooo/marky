import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ZoomAction } from '../shared/zoom'
import type {
  ContextMenuRequest,
  DocumentViewState,
  PaneSide,
  PanelEdges
} from '../shared/context-menu'
import type { FocusState } from '../shared/focus-mode'
import type { AppSettings, ThemeState } from '../shared/settings'
import type { PdfRotation, ReadingPosition } from '../shared/reading-position'
import type { RecentEntry } from '../shared/recent-files'
import type { Cover } from '../shared/cover'
import type { FileInfo } from '../shared/document-info'
import type { OutputDocument, OutputProgress } from '../shared/document-output'
import type { Bookmark } from '../shared/bookmark'
import type { Highlight, HighlightColor, NewHighlight } from '../shared/highlight'
import type { PageCalls, PageContextMenu, PageReady } from '../shared/page'
import type {
  FolderChange,
  FolderEntry,
  FolderSearch,
  FolderSearchUpdate,
  FolderSort
} from '../shared/folder'
import type { Language } from '../shared/i18n'
import type { NavigationDirection, NavigationState } from '../shared/navigation'
import type {
  AgentPanelState,
  AgentChatEntry,
  AgentEvent,
  AgentModel,
  AgentRequest,
  AgentSubject,
  AgentStatus
} from '../shared/agent'
export type { ThemeMode, ThemeState } from '../shared/settings'
export type { RecentEntry } from '../shared/recent-files'

export interface FilePayload {
  path: string
  content: string
  /** A code file: `content` is one fenced block. */
  code?: boolean
  baseUrl?: string
  position?: ReadingPosition
  /** Back, forward or a bookmark led to the position; else it is where the file was left. */
  arrived?: boolean
  hash?: string
}

export interface PdfPayload {
  path: string
  data: Uint8Array
  position?: ReadingPosition
  arrived?: boolean
  /** The one that opened this file earlier. */
  password?: string
}

export interface HtmlPayload {
  path: string
  url: string
  /** Set for image files, which Marky's own viewer shows. */
  image?: { data: Uint8Array; siblings: string[] }
  /** Set, and `url` of no use, while the file waits for its password. */
  locked?: { wrong: boolean }
}

type Unsubscribe = () => void

export interface TabsState {
  tabs: { id: number; path: string | null; settings: boolean }[]
  activeId: number
  /** The active tab, or both of a pair side by side. */
  shownIds: number[]
  navigation: NavigationState
  maximized: boolean
  /** Where the active tab's document card sits: the tab bar lines up with it. */
  edges: PanelEdges
  /** The Ask panel's conversation; empty for a new one. */
  chatTitle: string
}

export type TabCommand =
  | 'new-tab'
  | 'back'
  | 'forward'
  | 'sidebar'
  | 'open-folder'
  | 'quick-open'
  | 'agent'
  | 'split'
  | 'theme'
  | 'settings'
  | 'minimize'
  | 'maximize'
  | 'close'

/** Language main picked for this window, handed over via additionalArguments. */
const locale =
  process.argv.find((a) => a.startsWith('--app-locale='))?.slice('--app-locale='.length) ?? 'en'

// The theme main had when it made this page, on the root before the first paint; the
// renderer's theme state takes over from there. The preload usually runs before the root
// element exists, so it is marked as soon as the parser adds it.
if (process.argv.includes('--app-dark')) {
  const mark = (): boolean => {
    document.documentElement?.classList.add('dark')
    return document.documentElement !== null
  }
  if (!mark()) {
    const observer = new MutationObserver(() => mark() && observer.disconnect())
    observer.observe(document, { childList: true })
  }
}

/** Where a page that is not a file itself gets files from; unset in Electron. */
const fileOrigin = process.argv
  .find((a) => a.startsWith('--file-origin='))
  ?.slice('--file-origin='.length)

const api = {
  /** Initial UI language ('en' | 'ko'), resolved from saved settings and the OS locale. */
  locale,
  onLocaleUpdated: (cb: (locale: Language) => void): Unsubscribe => {
    const listener = (_e: unknown, locale: Language): void => cb(locale)
    ipcRenderer.on('locale:updated', listener)
    return () => ipcRenderer.removeListener('locale:updated', listener)
  },
  /** The address a page can load a local file from, given its file: address. */
  fileSource: (url: string): string =>
    fileOrigin && /^file:\/\//i.test(url) ? fileOrigin + url.slice('file://'.length) : url,
  isOutputWindow: process.argv.includes('--document-output'),
  /** This page is a Windows window's title bar with tabs, not a document. */
  isTabBar: process.argv.includes('--tab-bar'),
  /** This document sits in a tab; the tab bar above it owns navigation and the sidebar toggle. */
  tabbed: process.argv.includes('--tabbed'),
  /** This tab was created to show the settings page. */
  settingsTab: process.argv.includes('--settings-tab'),
  tabsReady: (): void => ipcRenderer.send('tabs:ready'),
  onTabsUpdated: (cb: (state: TabsState) => void): Unsubscribe => {
    const listener = (_e: unknown, state: TabsState): void => cb(state)
    ipcRenderer.on('tabs:updated', listener)
    return () => ipcRenderer.removeListener('tabs:updated', listener)
  },
  /** The active tab's card edges moved; startedAt (epoch ms) is set when they slide. */
  onPanelEdges: (cb: (edges: PanelEdges, startedAt: number | null) => void): Unsubscribe => {
    const listener = (_e: unknown, edges: PanelEdges, startedAt: number | null): void =>
      cb(edges, startedAt)
    ipcRenderer.on('tabs:panel-edges', listener)
    return () => ipcRenderer.removeListener('tabs:panel-edges', listener)
  },
  activateTab: (id: number): void => ipcRenderer.send('tabs:activate', id),
  closeTab: (id: number): void => ipcRenderer.send('tabs:close', id),
  tabCommand: (command: TabCommand): void => ipcRenderer.send('tabs:command', command),
  /** Right-click on a tab. */
  showTabContextMenu: (id: number): void => ipcRenderer.send('tabs:context', id),
  /** This document has one half of the window, or all of it again (null). */
  onPane: (cb: (side: PaneSide | null) => void): Unsubscribe => {
    const listener = (_e: unknown, side: PaneSide | null): void => cb(side)
    ipcRenderer.on('tabs:pane', listener)
    return () => ipcRenderer.removeListener('tabs:pane', listener)
  },
  /**
   * Focus mode began, ended or shows something. The change belongs in the frame in which
   * this page gets `height`, at once when that is null; `turn` goes back once it is drawn.
   */
  onFocusMode: (
    cb: (state: FocusState, height: number | null, turn: number) => void
  ): Unsubscribe => {
    const listener = (_e: unknown, state: FocusState, height: number | null, turn: number): void =>
      cb(state, height, turn)
    ipcRenderer.on('focus:updated', listener)
    return () => ipcRenderer.removeListener('focus:updated', listener)
  },
  focusDrawn: (turn: number): void => ipcRenderer.send('focus:drawn', turn),
  endFocusMode: (): void => ipcRenderer.send('focus:end'),
  /** While true, the mouse at the window's edges neither shows nor hides anything. */
  holdFocusMode: (hold: boolean): void => ipcRenderer.send('focus:hold', hold),
  /** How far the sidebar that shows over the document reaches into the window. */
  reportFocusSidebar: (width: number): void => ipcRenderer.send('focus:sidebar', width),
  showTabMenu: (x: number, y: number): void => ipcRenderer.send('tabs:menu', x, y),
  getOutputDocument: (): Promise<OutputDocument> => ipcRenderer.invoke('output:document'),
  outputReady: (error?: string): void => ipcRenderer.send('output:ready', error),
  reportOutputProgress: (done: number, total: number): void =>
    ipcRenderer.send('output:progress', done, total),
  /** This document is being prepared for printing. */
  onOutputProgress: (cb: (progress: OutputProgress) => void): Unsubscribe => {
    const listener = (_e: unknown, progress: OutputProgress): void => cb(progress)
    ipcRenderer.on('output:progress', listener)
    return () => ipcRenderer.removeListener('output:progress', listener)
  },
  cancelOutput: (): void => ipcRenderer.send('output:cancel'),

  /** Ask main to open a path (any supported type) into this window. */
  openPath: (path: string): Promise<void> => ipcRenderer.invoke('file:open', path),
  /** Disk path of a dropped file; Electron 32 removed `File.path`. Empty when not on disk. */
  /** Opens files dropped together: the first here, the others in tabs. */
  openFiles: (paths: string[]): void => ipcRenderer.send('files:open', paths),
  /** Remembers what opened a protected PDF, until Muni closes. */
  reportPdfPassword: (path: string, password: string): void =>
    ipcRenderer.send('pdf:password', path, password),
  /** Opens the Office or Hangul file on screen again, with its password. */
  unlockDocument: (path: string, password: string): void =>
    ipcRenderer.send('document:unlock', path, password),
  /** The open PDF's own names for its pages; null when it has none. */
  reportPageLabels: (path: string, labels: string[] | null): void =>
    ipcRenderer.send('pdf:page-labels', path, labels),
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  openDocumentLink: (href: string): Promise<void> => ipcRenderer.invoke('document:open-link', href),
  /** Text of the Markdown or text file a link leads to, as Markdown; null for any other link. */
  previewDocumentLink: (href: string): Promise<string | null> =>
    ipcRenderer.invoke('document:preview-link', href),
  navigateDocument: (direction: NavigationDirection): Promise<void> =>
    ipcRenderer.invoke('navigation:move', direction),
  /** Before going elsewhere in the open PDF: back returns to this place. */
  rememberPlace: (path: string, position: ReadingPosition): void =>
    ipcRenderer.send('navigation:jump', path, position),
  /** Back, forward or a bookmark leads to a place in the PDF already open. */
  onPdfGo: (cb: (path: string, position: ReadingPosition) => void): Unsubscribe => {
    const listener = (_e: unknown, to: { path: string; position: ReadingPosition }): void =>
      cb(to.path, to.position)
    ipcRenderer.on('pdf:go', listener)
    return () => ipcRenderer.removeListener('pdf:go', listener)
  },
  onNavigationUpdated: (cb: (state: NavigationState) => void): Unsubscribe => {
    const listener = (_e: unknown, state: NavigationState): void => cb(state)
    ipcRenderer.on('navigation:updated', listener)
    return () => ipcRenderer.removeListener('navigation:updated', listener)
  },
  saveReadingPosition: (path: string, position: ReadingPosition): void =>
    ipcRenderer.send('reading:save', path, position),
  getTheme: (): Promise<ThemeState> => ipcRenderer.invoke('theme:get'),
  toggleTheme: (): Promise<ThemeState> => ipcRenderer.invoke('theme:toggle'),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:update', patch),
  resetSettings: (): Promise<AppSettings | null> => ipcRenderer.invoke('settings:reset'),
  onSettingsReset: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('settings:reset', listener)
    return () => ipcRenderer.removeListener('settings:reset', listener)
  },
  onSettingsUpdated: (cb: (settings: AppSettings) => void): Unsubscribe => {
    const listener = (_e: unknown, settings: AppSettings): void => cb(settings)
    ipcRenderer.on('settings:updated', listener)
    return () => ipcRenderer.removeListener('settings:updated', listener)
  },
  /** Settings needs room: a compact home window grows to the size setting. */
  growWindow: (): void => ipcRenderer.send('window:grow'),
  /** Windows: open settings in a tab of their own. */
  requestSettings: (): void => ipcRenderer.send('settings:request'),
  /** Close this tab (a settings tab with nothing else in it). */
  closeSelfTab: (): void => ipcRenderer.send('tabs:close-self'),
  /** `dedicated`: this tab was made for the settings page. */
  onSettingsOpen: (cb: (dedicated: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, dedicated: boolean): void => cb(dedicated === true)
    ipcRenderer.on('settings:open', listener)
    return () => ipcRenderer.removeListener('settings:open', listener)
  },
  onSettingsClose: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('settings:close', listener)
    return () => ipcRenderer.removeListener('settings:close', listener)
  },

  /** Tell main this window's IPC listeners are attached (see renderer:ready). */
  notifyReady: (): Promise<void> => ipcRenderer.invoke('renderer:ready'),

  /** Open the native file picker for this window (same dialog as File → Open). */
  openDialog: (): Promise<void> => ipcRenderer.invoke('dialog:open'),

  showContextMenu: (request: ContextMenuRequest): void =>
    ipcRenderer.send('context-menu:show', request),
  /** Where the document card sits; startedAt (epoch ms) when a panel slides it there. */
  reportPanelEdges: (edges: PanelEdges, startedAt: number | null): void =>
    ipcRenderer.send('document:panel-edges', edges, startedAt),
  updateDocumentView: (state: DocumentViewState): void =>
    ipcRenderer.send('document:view-state', state),
  onPdfContinuous: (cb: (continuous: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, continuous: boolean): void => cb(continuous)
    ipcRenderer.on('pdf:continuous', listener)
    return () => ipcRenderer.removeListener('pdf:continuous', listener)
  },
  onPdfSpread: (cb: (spread: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, spread: boolean): void => cb(spread)
    ipcRenderer.on('pdf:spread', listener)
    return () => ipcRenderer.removeListener('pdf:spread', listener)
  },
  /** Turn the PDF's pages this far clockwise. */
  onPdfRotate: (cb: (by: PdfRotation) => void): Unsubscribe => {
    const listener = (_e: unknown, by: PdfRotation): void => cb(by)
    ipcRenderer.on('pdf:rotate', listener)
    return () => ipcRenderer.removeListener('pdf:rotate', listener)
  },
  /** The menu: mark a part of the PDF to copy as a picture. */
  onPdfCopyRegion: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('pdf:copy-region', listener)
    return () => ipcRenderer.removeListener('pdf:copy-region', listener)
  },
  /** Puts a PNG on the clipboard; false when it could not. */
  copyPicture: (png: Uint8Array): Promise<boolean> => ipcRenderer.invoke('picture:copy', png),
  /** The context menu: fit the column, figure or table right-clicked to the window, or return. */
  onPdfZoomArea: (cb: (action: 'here' | 'back') => void): Unsubscribe => {
    const listener = (_e: unknown, action: 'here' | 'back'): void => cb(action)
    ipcRenderer.on('pdf:zoom-area', listener)
    return () => ipcRenderer.removeListener('pdf:zoom-area', listener)
  },
  onDocumentSelectAll: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('document:select-all', listener)
    return () => ipcRenderer.removeListener('document:select-all', listener)
  },
  /** The heading's context menu: fold (true) or unfold every section. */
  onFoldAll: (cb: (fold: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, fold: boolean): void => cb(fold)
    ipcRenderer.on('sections:fold-all', listener)
    return () => ipcRenderer.removeListener('sections:fold-all', listener)
  },
  onDocumentInfo: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('document:info-request', listener)
    return () => ipcRenderer.removeListener('document:info-request', listener)
  },
  /** What the file system knows about the open document. */
  getFileInfo: (): Promise<FileInfo | null> => ipcRenderer.invoke('document:info'),
  /** Shows the open document in Explorer or Finder. */
  showInFolder: (): void => ipcRenderer.send('document:show-in-folder'),
  onDocumentFind: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('document:find', listener)
    return () => ipcRenderer.removeListener('document:find', listener)
  },
  onDocumentFindClose: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('document:find-close', listener)
    return () => ipcRenderer.removeListener('document:find-close', listener)
  },
  onGoToLine: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('document:go-to-line', listener)
    return () => ipcRenderer.removeListener('document:go-to-line', listener)
  },
  onDocumentOpenAnchor: (cb: (hash: string) => void): Unsubscribe => {
    const listener = (_e: unknown, hash: string): void => cb(hash)
    ipcRenderer.on('document:open-anchor', listener)
    return () => ipcRenderer.removeListener('document:open-anchor', listener)
  },

  /** Folder shown in the sidebar: pick one, list one level of it, hear File → Open Folder. */
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('folder:pick'),
  /** `null` when the folder is gone or unreadable. */
  listFolder: (dir: string, sort: FolderSort): Promise<FolderEntry[] | null> =>
    ipcRenderer.invoke('folder:list', dir, sort),
  /** Hear changes in these folders (the root first; none to stop). False when that is not possible. */
  watchFolders: (dirs: string[], sort: FolderSort): Promise<boolean> =>
    ipcRenderer.invoke('folder:watch', dirs, sort),
  onFolderChanged: (cb: (change: FolderChange) => void): Unsubscribe => {
    const listener = (_e: unknown, change: FolderChange): void => cb(change)
    ipcRenderer.on('folder:changed', listener)
    return () => ipcRenderer.removeListener('folder:changed', listener)
  },
  /** Ends the search before it; an empty query only does that. */
  searchFolder: (dir: string, query: string): Promise<FolderSearch> =>
    ipcRenderer.invoke('folder:search', dir, query),
  onFolderSearchUpdate: (cb: (update: FolderSearchUpdate) => void): Unsubscribe => {
    const listener = (_e: unknown, update: FolderSearchUpdate): void => cb(update)
    ipcRenderer.on('folder:search-update', listener)
    return () => ipcRenderer.removeListener('folder:search-update', listener)
  },
  onFolderPickRequest: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('folder:pick-request', listener)
    return () => ipcRenderer.removeListener('folder:pick-request', listener)
  },

  listHighlights: (path: string): Promise<Highlight[]> =>
    ipcRenderer.invoke('highlights:list', path),
  addHighlight: (highlight: NewHighlight): Promise<void> =>
    ipcRenderer.invoke('highlights:add', highlight),
  setHighlightColor: (id: string, color: HighlightColor): Promise<void> =>
    ipcRenderer.invoke('highlights:color', id, color),
  removeHighlight: (id: string): Promise<void> => ipcRenderer.invoke('highlights:remove', id),
  onHighlightsUpdated: (cb: (update: { path: string; list: Highlight[] }) => void): Unsubscribe => {
    const listener = (_e: unknown, update: { path: string; list: Highlight[] }): void => cb(update)
    ipcRenderer.on('highlights:updated', listener)
    return () => ipcRenderer.removeListener('highlights:updated', listener)
  },
  /** Asks the script inside the open HTML page, Office file or e-book; null when there is none. */
  callPage: <K extends keyof PageCalls>(
    call: K,
    value: Parameters<PageCalls[K]>[0]
  ): Promise<ReturnType<PageCalls[K]> | null> => ipcRenderer.invoke('page:call', call, value),
  onPageReady: (cb: (page: PageReady) => void): Unsubscribe => {
    const listener = (_e: unknown, page: PageReady): void => cb(page)
    ipcRenderer.on('page:ready', listener)
    return () => ipcRenderer.removeListener('page:ready', listener)
  },
  /** The heading the reader is under, each time it changes. */
  onPageHeading: (cb: (path: string, id: string | null) => void): Unsubscribe => {
    const listener = (_e: unknown, path: string, id: string | null): void => cb(path, id)
    ipcRenderer.on('page:heading', listener)
    return () => ipcRenderer.removeListener('page:heading', listener)
  },
  onPageContextMenu: (cb: (menu: PageContextMenu) => void): Unsubscribe => {
    const listener = (_e: unknown, menu: PageContextMenu): void => cb(menu)
    ipcRenderer.on('page:context-menu', listener)
    return () => ipcRenderer.removeListener('page:context-menu', listener)
  },
  /** `color`: the action 'color' has one, for a new highlight or the one clicked. */
  onHighlightRequest: (
    cb: (action: 'add' | 'remove' | 'color', color?: HighlightColor) => void
  ): Unsubscribe => {
    const listener = (
      _e: unknown,
      action: 'add' | 'remove' | 'color',
      color?: HighlightColor
    ): void => cb(action, color)
    ipcRenderer.on('highlight:request', listener)
    return () => ipcRenderer.removeListener('highlight:request', listener)
  },
  listBookmarks: (): Promise<Bookmark[]> => ipcRenderer.invoke('bookmarks:list'),
  /**
   * Bookmark the open document where the reader is, or remove the bookmark already
   * there. False when it cannot be bookmarked.
   */
  toggleBookmark: (label: string, page?: number): Promise<'added' | 'removed' | false> =>
    ipcRenderer.invoke('bookmarks:toggle', label, page),
  /** Whether the reader's spot in the open document has a bookmark. */
  bookmarkHere: (): Promise<boolean> => ipcRenderer.invoke('bookmarks:here'),
  onBookmarkHere: (cb: (here: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, here: boolean): void => cb(here)
    ipcRenderer.on('bookmark:here', listener)
    return () => ipcRenderer.removeListener('bookmark:here', listener)
  },
  removeBookmark: (id: string): Promise<void> => ipcRenderer.invoke('bookmarks:remove', id),
  openBookmark: (id: string): Promise<void> => ipcRenderer.invoke('bookmarks:open', id),
  onBookmarksUpdated: (cb: (bookmarks: Bookmark[]) => void): Unsubscribe => {
    const listener = (_e: unknown, bookmarks: Bookmark[]): void => cb(bookmarks)
    ipcRenderer.on('bookmarks:updated', listener)
    return () => ipcRenderer.removeListener('bookmarks:updated', listener)
  },
  /** `page`: the PDF page right-clicked, when the context menu asked. */
  onBookmarkAddRequest: (cb: (page?: number) => void): Unsubscribe => {
    const listener = (_e: unknown, page?: number): void => cb(page)
    ipcRenderer.on('bookmark:add-request', listener)
    return () => ipcRenderer.removeListener('bookmark:add-request', listener)
  },

  listRecent: (): Promise<RecentEntry[]> => ipcRenderer.invoke('recent:list'),
  onQuickOpen: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('recent:quick-open', listener)
    return () => ipcRenderer.removeListener('recent:quick-open', listener)
  },
  openRecent: (path: string): Promise<void> => ipcRenderer.invoke('recent:open', path),
  removeRecent: (path: string): Promise<void> => ipcRenderer.invoke('recent:remove', path),
  setRecentPinned: (path: string, pinned: boolean): Promise<void> =>
    ipcRenderer.invoke('recent:set-pinned', path, pinned),
  /** The home screen's pictures of the recent files, by path. */
  listCovers: (): Promise<Record<string, Cover>> => ipcRenderer.invoke('covers:list'),
  /** Whether the open document has no cover yet, or only one of an older version. */
  coverWanted: (path: string): Promise<boolean> => ipcRenderer.invoke('covers:wanted', path),
  saveCover: (path: string, cover: Cover): void => ipcRenderer.send('covers:save', path, cover),
  clearRecent: (): Promise<void> => ipcRenderer.invoke('recent:clear'),
  onRecentUpdated: (cb: (entries: RecentEntry[]) => void): Unsubscribe => {
    const listener = (_e: unknown, entries: RecentEntry[]): void => cb(entries)
    ipcRenderer.on('recent:updated', listener)
    return () => ipcRenderer.removeListener('recent:updated', listener)
  },

  onFileOpened: (cb: (data: FilePayload) => void): Unsubscribe => {
    const listener = (_e: unknown, data: FilePayload): void => cb(data)
    ipcRenderer.on('file:opened', listener)
    return () => ipcRenderer.removeListener('file:opened', listener)
  },
  onFileChanged: (cb: (data: FilePayload) => void): Unsubscribe => {
    const listener = (_e: unknown, data: FilePayload): void => cb(data)
    ipcRenderer.on('file:changed', listener)
    return () => ipcRenderer.removeListener('file:changed', listener)
  },
  /** The open file was deleted or moved away (true), or is back (false). */
  onFileMissing: (cb: (missing: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, missing: boolean): void => cb(missing)
    ipcRenderer.on('file:missing', listener)
    return () => ipcRenderer.removeListener('file:missing', listener)
  },
  onFileClosed: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('file:closed', listener)
    return () => ipcRenderer.removeListener('file:closed', listener)
  },
  onPdfOpened: (cb: (data: PdfPayload) => void): Unsubscribe => {
    const listener = (_e: unknown, data: PdfPayload): void => cb(data)
    ipcRenderer.on('file:opened-pdf', listener)
    return () => ipcRenderer.removeListener('file:opened-pdf', listener)
  },
  onPdfChanged: (cb: (data: PdfPayload) => void): Unsubscribe => {
    const listener = (_e: unknown, data: PdfPayload): void => cb(data)
    ipcRenderer.on('file:changed-pdf', listener)
    return () => ipcRenderer.removeListener('file:changed-pdf', listener)
  },
  onHtmlOpened: (cb: (data: HtmlPayload) => void): Unsubscribe => {
    const listener = (_e: unknown, data: HtmlPayload): void => cb(data)
    ipcRenderer.on('file:opened-html', listener)
    return () => ipcRenderer.removeListener('file:opened-html', listener)
  },
  onThemeUpdated: (cb: (state: ThemeState) => void): Unsubscribe => {
    const listener = (_e: unknown, state: ThemeState): void => cb(state)
    ipcRenderer.on('theme:updated', listener)
    return () => ipcRenderer.removeListener('theme:updated', listener)
  },
  /** This page has drawn the theme it was sent (Windows: main then uncovers the window). */
  themePainted: (): void => ipcRenderer.send('theme:painted'),
  onSidebarToggle: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('sidebar:toggle', listener)
    return () => ipcRenderer.removeListener('sidebar:toggle', listener)
  },
  onAgentToggle: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('agent:toggle', listener)
    return () => ipcRenderer.removeListener('agent:toggle', listener)
  },
  /** The Ask panel's models that are installed on this computer. */
  agentModels: (): Promise<AgentModel[]> => ipcRenderer.invoke('agent:models'),
  /** Ask about this tab's document; the answer streams back through onAgentEvent. */
  agentAsk: (request: AgentRequest): void => ipcRenderer.send('agent:ask', request),
  /** The open document's saved conversation. */
  agentChat: (): Promise<AgentPanelState> => ipcRenderer.invoke('agent:chat'),
  /** Another conversation is open; `focus` when this document's question box gets the keys. */
  onAgentChatChanged: (cb: (focus: boolean) => void): Unsubscribe => {
    const listener = (_e: unknown, focus: boolean): void => cb(focus)
    ipcRenderer.on('agent:chat-changed', listener)
    return () => ipcRenderer.removeListener('agent:chat-changed', listener)
  },
  newChat: (): void => ipcRenderer.send('agent:new-chat'),
  /** Opens or closes the menu of this document's conversations, in the Ask panel. */
  toggleChatMenu: (): void => ipcRenderer.send('agent:chat-menu'),
  onToggleChatMenu: (cb: () => void): Unsubscribe => {
    const listener = (): void => cb()
    ipcRenderer.on('agent:chat-menu', listener)
    return () => ipcRenderer.removeListener('agent:chat-menu', listener)
  },
  agentChats: (): Promise<AgentChatEntry[]> => ipcRenderer.invoke('agent:chats'),
  openChat: (id: number): void => ipcRenderer.send('agent:open-chat', id),
  /** "Ask About Selection" or "Ask About Page N" in the context menu. */
  onAgentSubject: (cb: (subject: AgentSubject) => void): Unsubscribe => {
    const listener = (_e: unknown, subject: AgentSubject): void => cb(subject)
    ipcRenderer.on('agent:subject', listener)
    return () => ipcRenderer.removeListener('agent:subject', listener)
  },
  /** The conversation's title, for the Windows tab bar; empty for a new one. */
  reportChatTitle: (title: string): void => ipcRenderer.send('document:chat-title', title),
  /** Makes a change an answer proposes to the document, or takes it back. */
  agentEdit: (id: string, index: number, apply: boolean): void =>
    ipcRenderer.send('agent:edit', id, index, apply),
  agentStop: (id: string): void => ipcRenderer.send('agent:stop', id),
  /** Whether each model is installed and signed in, for settings. */
  agentStatus: (): Promise<AgentStatus[]> => ipcRenderer.invoke('agent:status'),
  /** Delete the document copies and sessions the Ask panel left behind. */
  /** Asks the reader first; false when they kept the data. */
  agentClear: (): Promise<boolean> => ipcRenderer.invoke('agent:clear'),
  onAgentEvent: (cb: (event: AgentEvent) => void): Unsubscribe => {
    const listener = (_e: unknown, event: AgentEvent): void => cb(event)
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  },
  onDocumentZoom: (cb: (action: ZoomAction) => void): Unsubscribe => {
    const listener = (_e: unknown, action: ZoomAction): void => cb(action)
    ipcRenderer.on('document:zoom', listener)
    return () => ipcRenderer.removeListener('document:zoom', listener)
  }
}

contextBridge.exposeInMainWorld('marky', api)

export type MarkyApi = typeof api
