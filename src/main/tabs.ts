import { BrowserWindow, WebContentsView } from 'electron'
import type { WebContents, WebPreferences } from 'electron'
import type { NavigationState } from '../shared/navigation'
import type { PaneSide, PanelEdges } from '../shared/context-menu'

/**
 * Windows tabs. The window's own page is the tab bar; each tab is a document renderer
 * in a WebContentsView below it, and only the active tab's view is attached. Two tabs can
 * be a pair: then both are attached, side by side, and the active one has the keys.
 */

/** Tab bar height (TabBar.tsx h-10); the document views start below it. */
export const TAB_BAR_HEIGHT = 40

interface TabStrip {
  views: WebContentsView[]
  active: WebContentsView
  /** Two tabs shown side by side whenever either is active: left, right. */
  pair?: [WebContentsView, WebContentsView]
}

/** What this module needs from the rest of the main process. */
export interface TabHost {
  webPreferences: (settingsTab: boolean) => WebPreferences
  /** Wire a new tab's renderer up as a document. */
  startDoc: (doc: WebContents, win: BrowserWindow, filePath?: string) => void
  /** Load the app into a tab's renderer. */
  load: (doc: WebContents) => void
  windowOf: (doc: WebContents) => BrowserWindow | undefined
  focusedDoc: () => WebContents | undefined
  /** What the tab bar shows for one tab. */
  tabInfo: (doc: WebContents) => { path: string | null; settings: boolean }
  /** The active tab's history, and its sidebar width when the sidebar shows. */
  activeInfo: (doc: WebContents) => {
    navigation: NavigationState
    edges: PanelEdges
    chatTitle: string
  }
  /** This tab became one half of a pair, or is on its own again. */
  paired: (doc: WebContents, side: PaneSide | null) => void
  /** The active tab changed: menus that follow the document need a refresh. */
  activated: () => void
  /** Tabs were opened, closed or given another document. */
  changed: () => void
}

let host: TabHost
export function initTabs(tabHost: TabHost): void {
  host = tabHost
}

/** Tabs of each window, keyed by BrowserWindow id. */
const strips = new Map<number, TabStrip>()

export function hasTabs(win: BrowserWindow): boolean {
  return strips.has(win.id)
}

/** Every window that has a tab bar. */
export function tabbedWindows(): BrowserWindow[] {
  return [...strips.keys()]
    .map((id) => BrowserWindow.fromId(id))
    .filter((win): win is BrowserWindow => win !== null)
}

/** The renderers of a window's tabs, in tab order. */
export function tabsOf(win: BrowserWindow): WebContents[] {
  return strips.get(win.id)?.views.map((view) => view.webContents) ?? []
}

export function activeTab(win: BrowserWindow): WebContents | undefined {
  return strips.get(win.id)?.active.webContents
}

/** The tabs on screen: the active one, or the pair it belongs to. */
function shownViews({ active, pair }: TabStrip): WebContentsView[] {
  return pair?.includes(active) ? pair : [active]
}

/** The two documents side by side in a window now: left, right. */
export function paneDocs(win: BrowserWindow): [WebContents, WebContents] | undefined {
  const strip = strips.get(win.id)
  const views = strip ? shownViews(strip) : []
  return views.length === 2 ? [views[0].webContents, views[1].webContents] : undefined
}

/** Tabs not opened yet since they were added: their app loads when they first show. */
const asleep = new WeakSet<WebContents>()

/** Add a tab behind the active one. It costs next to nothing until it is opened. */
export function addSleepingTab(win: BrowserWindow, filePath: string, index?: number): void {
  const strip = strips.get(win.id)
  if (!strip) return
  const view = new WebContentsView({ webPreferences: host.webPreferences(false) })
  view.setBackgroundColor('#00000000')
  strip.views.splice(index ?? strip.views.length, 0, view)
  asleep.add(view.webContents)
  host.startDoc(view.webContents, win, filePath)
  syncTabs(win)
}

export function addTab(win: BrowserWindow, filePath?: string, settingsTab = false): WebContents {
  const view = new WebContentsView({ webPreferences: host.webPreferences(settingsTab) })
  view.setBackgroundColor('#00000000')
  const strip = strips.get(win.id)
  if (strip) strip.views.push(view)
  else strips.set(win.id, { views: [view], active: view })
  win.contentView.addChildView(view)
  host.startDoc(view.webContents, win, filePath)
  host.load(view.webContents)
  activateTab(view.webContents)
  return view.webContents
}

function tabOf(
  doc: WebContents
): { win: BrowserWindow; strip: TabStrip; index: number } | undefined {
  const win = host.windowOf(doc)
  const strip = win && strips.get(win.id)
  const index = strip?.views.findIndex((view) => view.webContents === doc) ?? -1
  return win && strip && index >= 0 ? { win, strip, index } : undefined
}

export function activateTab(doc: WebContents): void {
  const tab = tabOf(doc)
  if (!tab) return
  tab.strip.active = tab.strip.views[tab.index]
  // Only what shows stays attached to the window.
  const shown = shownViews(tab.strip)
  for (const view of tab.strip.views)
    if (!shown.includes(view)) tab.win.contentView.removeChildView(view)
  for (const view of shown) {
    if (asleep.delete(view.webContents)) host.load(view.webContents)
    tab.win.contentView.addChildView(view)
  }
  layoutTabs(tab.win)
  doc.focus()
  syncTabs(tab.win)
  host.activated()
}

/** A pane beside the active one took the keys (a click in it): it is the active tab now. */
export function paneFocused(doc: WebContents): void {
  const tab = tabOf(doc)
  const view = tab?.strip.views[tab.index]
  if (!tab || !view || view === tab.strip.active || !shownViews(tab.strip).includes(view)) return
  tab.strip.active = view
  syncTabs(tab.win)
  host.activated()
}

/** Show two tabs of a window side by side, in place of any pair it had. */
export function pairTabs(left: WebContents, right: WebContents): void {
  const [a, b] = [tabOf(left), tabOf(right)]
  if (!a || !b || a.strip !== b.strip || left === right) return
  unpairTabs(a.win)
  a.strip.pair = [a.strip.views[a.index], b.strip.views[b.index]]
  host.paired(left, 'left')
  host.paired(right, 'right')
  activateTab(right)
}

/** The pair's tabs are on their own again; the active one stays on screen. */
export function unpairTabs(win: BrowserWindow): void {
  const strip = strips.get(win.id)
  if (!strip?.pair) return
  const { pair } = strip
  strip.pair = undefined
  for (const view of pair) if (strip.views.includes(view)) host.paired(view.webContents, null)
  activateTab(strip.active.webContents)
}

/** Close a tab; the window goes with its last one. */
export function closeTab(doc: WebContents): void {
  const tab = tabOf(doc)
  if (!tab) return
  const { win, strip, index } = tab
  if (strip.views.length === 1) {
    win.close()
    return
  }
  const [view] = strip.views.splice(index, 1)
  // The other half of a pair takes the whole window.
  const other = strip.pair?.includes(view) && strip.pair.find((half) => half !== view)
  if (other) {
    if (strip.active === view) strip.active = other
    unpairTabs(win)
  }
  win.contentView.removeChildView(view)
  doc.close()
  if (strip.active === view)
    activateTab(strip.views[Math.min(index, strip.views.length - 1)].webContents)
  else syncTabs(win)
}

/** The window closed: a view's renderer outlives its window unless closed explicitly. */
export function closeTabs(win: BrowserWindow): void {
  for (const view of strips.get(win.id)?.views ?? []) view.webContents.close()
  strips.delete(win.id)
}

/** Ctrl+Tab and Ctrl+Shift+Tab: the next or previous tab, wrapping around. */
export function switchTab(step: 1 | -1): void {
  const doc = host.focusedDoc()
  const tab = doc && tabOf(doc)
  if (!tab || tab.strip.views.length < 2) return
  const count = tab.strip.views.length
  activateTab(tab.strip.views[(tab.index + step + count) % count].webContents)
}

/** Ctrl+1–8 pick that tab; Ctrl+9 the last, as in browsers. */
export function goToTab(number: number): void {
  const doc = host.focusedDoc()
  const tab = doc && tabOf(doc)
  if (!tab) return
  const view = number === 9 ? tab.strip.views.at(-1) : tab.strip.views[number - 1]
  if (view) activateTab(view.webContents)
}

export function layoutTabs(win: BrowserWindow): void {
  const [width, height] = win.getContentSize()
  const strip = strips.get(win.id)
  const half = Math.round(width / 2)
  for (const view of strip?.views ?? []) {
    const side = strip?.pair?.indexOf(view) ?? -1
    view.setBounds({
      x: side === 1 ? half : 0,
      y: TAB_BAR_HEIGHT,
      width: side < 0 ? width : side ? width - half : half,
      height: Math.max(0, height - TAB_BAR_HEIGHT)
    })
  }
}

/** Send a window's tab bar its tabs, the active tab's history, and the maximized state. */
export function syncTabs(win: BrowserWindow | undefined): void {
  const strip = win && !win.isDestroyed() ? strips.get(win.id) : undefined
  if (!win || !strip) return
  const active = strip.active.webContents
  win.webContents.send('tabs:updated', {
    tabs: strip.views.map((view) => ({
      id: view.webContents.id,
      ...host.tabInfo(view.webContents)
    })),
    activeId: active.id,
    shownIds: shownViews(strip).map((view) => view.webContents.id),
    maximized: win.isMaximized(),
    ...host.activeInfo(active)
  })
  host.changed()
}

/** The window whose tab bar sent an IPC message. */
export function senderTabBar(e: { sender: WebContents }): BrowserWindow | undefined {
  const win = BrowserWindow.fromWebContents(e.sender)
  return win && e.sender === win.webContents && strips.has(win.id) ? win : undefined
}

export function tabById(win: BrowserWindow | undefined, id: unknown): WebContents | undefined {
  return win && tabsOf(win).find((doc) => doc.id === id)
}
