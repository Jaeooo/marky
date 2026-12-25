// In the place of html/html-search-engine.ts, which has Electron search its <webview>.
import type { HtmlSearchEngine, HtmlSearchSnapshot } from '../renderer/src/html/html-search-engine'
import { sideOf } from './frame'

const FIND_DELAY_MS = 120

export function createHtmlSearchEngine(
  view: unknown,
  onUpdate: (snapshot: HtmlSearchSnapshot) => void
): HtmlSearchEngine {
  const frame = view as HTMLIFrameElement
  let snapshot = { query: '', total: 0, activeIndex: 0, pending: false, failed: false }
  let matchCase = false
  let active = false
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const page = (): ReturnType<typeof sideOf> => sideOf(frame.contentWindow)
  const publish = (patch: Partial<HtmlSearchSnapshot>): void => {
    snapshot = { ...snapshot, ...patch }
    if (!disposed) onUpdate(snapshot)
  }
  const clear = (): void => {
    clearTimeout(timer)
    page()?.find('', { matchCase, wholeWord: false })
    page()?.showMatch(-1, false)
  }
  const find = (): void => {
    const side = page()
    // Not loaded yet: `load` looks again.
    if (disposed || !active || !side) return
    const total = snapshot.query ? side.find(snapshot.query, { matchCase, wholeWord: false }) : 0
    publish({ total, activeIndex: 0, pending: false })
    side.showMatch(0, true)
  }
  const onLoad = (): void => {
    clearTimeout(timer)
    // After the frame's own listener, which makes the page ready.
    timer = setTimeout(find)
  }
  frame.addEventListener('load', onLoad)
  return {
    search(value, caseSensitive = false) {
      const query = value.trim() ? value : ''
      if (disposed || (active && query === snapshot.query && caseSensitive === matchCase)) return
      matchCase = caseSensitive
      active = true
      clear()
      publish({ query, total: 0, activeIndex: 0, pending: Boolean(query) })
      if (query) timer = setTimeout(find, FIND_DELAY_MS)
    },
    move(direction) {
      if (disposed || !active || snapshot.pending || !snapshot.total) return
      const { activeIndex, total } = snapshot
      publish({ activeIndex: (activeIndex + direction + total) % total })
      page()?.showMatch(snapshot.activeIndex, true)
    },
    close() {
      if (disposed || !active) return
      active = false
      clear()
      publish({ pending: false })
    },
    dispose() {
      clear()
      disposed = true
      frame.removeEventListener('load', onLoad)
    }
  }
}
