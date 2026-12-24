import { ipcMain, screen } from 'electron'
import type { BrowserWindow, WebContents } from 'electron'
import type { FocusState } from '../shared/focus-mode'
import {
  activeDoc,
  docWindows,
  documentViews,
  navigation,
  openDocs,
  pendingFiles,
  TABBED
} from './docs'
import { coverTabBar, paneDocs, TAB_BAR_HEIGHT, tabsOf } from './tabs'
import { edgeWatcher } from './window-edge'

/**
 * Focus mode of a window. Each document hides its own bars and panels, and shows them
 * over itself while the mouse is at the edge. On Windows the documents also cover the tab
 * bar, which is another page: a document draws the change first, then its view moves. The
 * views never move or change size while the bars come and go (TabCover in tabs.ts).
 *
 * The mouse is looked at from here: the tab bar, an HTML page, a strip that drags the
 * window and the window's own border would all hide it from the document.
 */

const TICK_MS = 80
/** Longest wait for the documents to draw a change. */
const DRAWN_MS = 400
/** By then the documents cover the tab bar on screen too. */
const COVERED_MS = 80
/** The document's toolbar and the bar of a PDF or a picture. */
const DOCUMENT_BARS = 74

interface Focus {
  show: FocusState['show']
  timer: NodeJS.Timeout
  /** What keeps things as they are: a document with a pressed button or a field in use, a menu. */
  holders: Set<number>
  /** How far the sidebar reaches into the window. */
  sidebar: number
}

/** The tab bar's menu, among the holders; the others are documents' ids. */
export const MENU = 0

const windows = new Map<BrowserWindow, Focus>()
/** Counts each window's changes, so an overtaken one stops. */
const turns = new WeakMap<BrowserWindow, number>()
/** Documents that still have to draw a change, and which. */
const waiting = new Map<number, { turn: number; done: () => void }>()
let changed: (win: BrowserWindow) => void = () => {}

export const inFocusMode = (win: BrowserWindow | null | undefined): boolean =>
  Boolean(win && windows.has(win))

/** The bars lie over the document, so the tab bar has no panels to line up with. */
export const barsOverDocument = (win: BrowserWindow | undefined): boolean =>
  Boolean(win && windows.get(win)?.show === 'bars')

/** A document is open or on its way. */
const hasDocument = (doc: WebContents | undefined): boolean =>
  Boolean(
    doc &&
    (openDocs.has(doc.id) || pendingFiles.has(doc.id) || navigation.get(doc.id)?.loading) &&
    !documentViews.get(doc.id)?.settingsOpen
  )

function shownDocs(win: BrowserWindow): WebContents[] {
  const active = activeDoc(win)
  return paneDocs(win) ?? (active ? [active] : [])
}

function stateFor(win: BrowserWindow, doc: WebContents): FocusState {
  const focus = windows.get(win)
  // Side by side, the window's left edge is the left document's.
  const hidden = focus?.show === 'sidebar' && paneDocs(win)?.[1] === doc
  return { on: Boolean(focus), show: hidden ? null : (focus?.show ?? null) }
}

/** The height a window's documents are to have; null where it does not change. */
const heightOf = (win: BrowserWindow): number | null =>
  TABBED ? win.getContentSize()[1] - (windows.has(win) ? 0 : TAB_BAR_HEIGHT) : null

/** Resolves once `doc` has drawn change number `turn`. */
function drawn(doc: WebContents, turn: number): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      if (waiting.get(doc.id)?.done === done) waiting.delete(doc.id)
      resolve()
    }
    const timer = setTimeout(done, DRAWN_MS)
    waiting.set(doc.id, { turn, done })
  })
}

async function update(win: BrowserWindow, began = false): Promise<void> {
  const turn = (turns.get(win) ?? 0) + 1
  turns.set(win, turn)
  const overtaken = (): boolean => turns.get(win) !== turn || win.isDestroyed()
  const active = activeDoc(win)
  const shown = shownDocs(win)
  const on = windows.has(win)
  const bars = barsOverDocument(win)
  const redrawn = Promise.all(shown.map((doc) => drawn(doc, turn)))
  for (const doc of TABBED ? tabsOf(win) : shown)
    doc.send(
      'focus:updated',
      { ...stateFor(win, doc), hint: began && doc === active },
      heightOf(win),
      turn
    )
  if (TABBED && !on) coverTabBar(win, undefined)
  else if (TABBED && began) coverTabBar(win, 'tall')
  // The tab bar draws its row without panels while it is still covered.
  if (bars || !on) changed(win)
  if (process.platform === 'darwin') win.setWindowButtonVisibility(!on || bars)
  if (!on) return
  await redrawn
  if (overtaken()) return
  if (TABBED) coverTabBar(win, bars ? 'under' : 'over')
  if (bars) return
  // And with its panels again once it is covered again.
  await new Promise((resolve) => setTimeout(resolve, COVERED_MS))
  if (!overtaken()) changed(win)
}

function look(win: BrowserWindow, watch: ReturnType<typeof edgeWatcher>): void {
  if (win.isDestroyed()) return endFocusMode(win)
  const focus = windows.get(win)
  if (!focus || focus.holders.has(MENU)) return
  if (shownDocs(win).some((doc) => focus.holders.has(doc.id))) return
  const { x, y, width, height } = win.getContentBounds()
  const mouse = screen.getCursorScreenPoint()
  const show = watch(
    win.isFocused() ? { x: mouse.x - x, y: mouse.y - y } : null,
    { width, height },
    { bars: (TABBED ? TAB_BAR_HEIGHT : 0) + DOCUMENT_BARS, sidebar: focus.sidebar }
  )
  if (show === focus.show) return
  focus.show = show
  void update(win)
}

export function endFocusMode(win: BrowserWindow | null | undefined): void {
  const focus = win && windows.get(win)
  if (!focus) return
  clearInterval(focus.timer)
  windows.delete(win)
  if (!win.isDestroyed()) void update(win)
}

export function toggleFocusMode(win: BrowserWindow | null | undefined): void {
  if (!win) return
  if (windows.has(win)) return endFocusMode(win)
  if (!hasDocument(activeDoc(win))) return
  const watch = edgeWatcher()
  const timer = setInterval(() => look(win, watch), TICK_MS)
  windows.set(win, { show: null, timer, holders: new Set(), sidebar: 0 })
  void update(win, true)
}

/** Focus mode ends where there is no document to read: the home screen and the settings. */
export function checkFocusMode(): void {
  for (const win of [...windows.keys()])
    if (win.isDestroyed() || !hasDocument(activeDoc(win))) endFocusMode(win)
}

/** A document that has just loaded: the window it is in may be in focus mode. */
export function sendFocusMode(doc: WebContents): void {
  const win = docWindows.get(doc)
  if (win && windows.has(win)) doc.send('focus:updated', stateFor(win, doc), heightOf(win), 0)
}

/** `holder` keeps what shows as it is, or no longer does. */
export function holdFocusMode(win: BrowserWindow, holder: number, hold: boolean): void {
  const holders = windows.get(win)?.holders
  if (hold) holders?.add(holder)
  else holders?.delete(holder)
}

/** `onChange`: the mode began or ended, or the bars came or went, in this window. */
export function registerFocusIpc(onChange: (win: BrowserWindow) => void): void {
  changed = onChange
  const windowOf = (e: { sender: WebContents }): BrowserWindow | undefined =>
    docWindows.get(e.sender)
  ipcMain.on('focus:drawn', (e, turn: unknown) => {
    const wait = waiting.get(e.sender.id)
    if (wait?.turn === turn) wait?.done()
  })
  ipcMain.on('focus:end', (e) => endFocusMode(windowOf(e)))
  ipcMain.on('focus:hold', (e, hold: unknown) => {
    const win = windowOf(e)
    if (win && typeof hold === 'boolean') holdFocusMode(win, e.sender.id, hold)
  })
  ipcMain.on('focus:sidebar', (e, width: unknown) => {
    const win = windowOf(e)
    const focus = win && windows.get(win)
    if (!focus || typeof width !== 'number' || !Number.isFinite(width)) return
    if (stateFor(win, e.sender).show === 'sidebar') focus.sidebar = width
  })
}
