// The opened page and the app: what src/main/html-pages.ts did for Electron's <webview>. The
// page is in a frame that runs no script, on the app's own origin, so that the app reads it.
import type { ReadingPosition } from '../shared/reading-position'
import type { PageCalls } from '../shared/page'
import { PAGE_CALLS } from '../shared/page'
import { emit, ipcRenderer, local } from './electron'
import { reportInput } from './keys'
import runForWindow from './page-side?for-window'
import type { PageSide } from './page-side'

const POLL_MS = 500

/** The page on screen. */
let shown: { path: string; page: PageSide; window: Window } | undefined
/** Where to begin in the next page to load, by its document. */
const restores = new Map<string, ReadingPosition>()
let zoom = 1

export const sideOf = (window: Window | null | undefined): PageSide | undefined =>
  (window as unknown as { muniPage?: PageSide } | null)?.muniPage

export const setZoom = (value: number): void => void (zoom = value)

function place(page: PageSide): ReadingPosition {
  const { scrollTop, scrollLeft, end } = page.state()
  return { zoom, scrollTop, scrollLeft, end: end > 0 ? end : undefined }
}

const scrollTo = (window: Window, { scrollLeft, scrollTop }: ReadingPosition): void =>
  window.document.scrollingElement?.scrollTo(scrollLeft, scrollTop)

/** Before the reader goes elsewhere in the page: back returns to this place. */
function leavePlace(): void {
  if (shown) ipcRenderer.send('navigation:jump', shown.path, place(shown.page))
}

ipcRenderer.on('file:opened-html', (_event, file: { path: string; position?: ReadingPosition }) => {
  restores.delete(file.path)
  if (file.position) restores.set(file.path, file.position)
  if (shown && shown.path !== file.path) shown = undefined
})
ipcRenderer.on('page:go', (_event, to: { path: string; position: ReadingPosition }) => {
  if (shown?.path === to.path) scrollTo(shown.window, to.position)
  // Not loaded yet: it begins there.
  else restores.set(to.path, to.position)
})
// It changed on disk: the new version, where the reader was.
ipcRenderer.on('page:reload', (_event, path: string) => {
  if (shown?.path !== path) return
  restores.set(path, place(shown.page))
  shown.window.location.reload()
})
ipcRenderer.on('page:follow', (_event, hash: string) => {
  if (shown) goTo(shown.window, hash)
})
ipcRenderer.on('page:select-all', () => {
  const { document } = shown?.window ?? {}
  document?.getSelection()?.selectAllChildren(document.body ?? document.documentElement)
})
local.set('page:call', (call, value) => {
  if (!shown || !PAGE_CALLS.includes(call as keyof PageCalls)) return null
  if (call === 'goTo') leavePlace()
  const run = shown.page.calls[call as keyof PageCalls] as (value: unknown) => unknown
  return run(value ?? null) ?? null
})

/** To a place in the page, which its address names. */
function goTo(window: Window, hash: string): void {
  leavePlace()
  if (hash.startsWith('#muni-chapter-')) sideOf(window)?.follow(hash)
  // No new entry in the history of the app's own page. The whole address: a bare hash would
  // be added to the app's address, and the frame would leave the page.
  else window.location.replace(new URL(hash || '#', window.location.href))
}

/** A click on a link: only one to a place in this page leads anywhere, as in Electron. */
function followLink(event: MouseEvent, window: Window): void {
  const link = (event.target as Element | null)?.closest?.('a, area')
  if (!link) return
  event.preventDefault()
  const href = link.getAttribute('href') ?? link.getAttribute('xlink:href')
  if (event.type !== 'click' || href === null) return
  const url = new URL(href, window.document.baseURI)
  const here = window.location
  if (url.pathname !== here.pathname || url.search !== here.search || !href.includes('#')) return
  goTo(window, url.hash)
}

/** Wires a page up once it has loaded. Returns what undoes it. */
export function followPage(
  frame: HTMLIFrameElement,
  path: string,
  /** It keeps a reading position: not a film or a song. */
  isPage: boolean
): () => void {
  const window = frame.contentWindow!
  const { document } = window
  const follow = (event: MouseEvent): void => followLink(event, window)
  document.addEventListener('click', follow)
  document.addEventListener('auxclick', follow)
  reportInput(window)
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey)
      emit('document:find-close')
  })
  document.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    const box = frame.getBoundingClientRect()
    const link = (event.target as Element | null)?.closest?.('a, area')
    const to = link?.getAttribute('href') ?? link?.getAttribute('xlink:href')
    // The file's own address, which the app knows it by.
    const href = to
      ? new URL(to, document.baseURI).href.replace(`${location.origin}/page/`, 'file://')
      : ''
    const at = { x: box.x + event.clientX * zoom, y: box.y + event.clientY * zoom }
    const selectionText = window.getSelection()?.toString() ?? ''
    if (isPage) emit('page:context-menu', { ...at, selectionText, href })
    else ipcRenderer.send('context-menu:show', { type: 'document', selectionText })
  })
  if (!isPage) return () => undefined

  const position = restores.get(path)
  restores.delete(path)
  if (position) scrollTo(window, position)
  runForWindow(window)
  const page = sideOf(window)!
  shown = { path, page, window }
  emit('page:ready', { path, headings: page.headings })
  ipcRenderer.send('covers:save', path, page.cover())

  let last = ''
  let heading: string | null = null
  const poll = (): void => {
    const state = page.state()
    if (state.heading !== heading) emit('page:heading', path, (heading = state.heading))
    const key = [state.scrollTop, state.scrollLeft, state.end].join()
    if (key === last) return
    last = key
    ipcRenderer.send('reading:save', path, place(page))
  }
  poll()
  const timer = setInterval(poll, POLL_MS)
  return () => {
    clearInterval(timer)
    if (shown?.page === page) shown = undefined
  }
}
