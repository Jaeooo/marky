export interface HtmlSearchSnapshot {
  query: string
  total: number
  activeIndex: number
  pending: boolean
  failed: boolean
}

/** Chromium searches the isolated guest; no document script or DOM access is needed. */
export function createHtmlSearchEngine(
  view: Electron.WebviewTag,
  onUpdate: (snapshot: HtmlSearchSnapshot) => void
) {
  let ready = false
  let active = false
  let disposed = false
  let requestId: number | undefined
  let matchCase = false
  let snapshot: HtmlSearchSnapshot = {
    query: '',
    total: 0,
    activeIndex: 0,
    pending: false,
    failed: false
  }
  const publish = (patch: Partial<HtmlSearchSnapshot>): void => {
    snapshot = { ...snapshot, ...patch }
    if (!disposed) onUpdate(snapshot)
  }
  const clear = (): void => {
    requestId = undefined
    if (!ready) return
    try {
      view.stopFindInPage('clearSelection')
    } catch {
      /* Guest may already be detached. */
    }
  }
  const find = (newSession: boolean, forward = true): void => {
    requestId = undefined
    if (!ready || !active || !snapshot.query) return
    try {
      // Electron's findNext maps to Chromium's new_session, despite the name.
      requestId = view.findInPage(snapshot.query, {
        forward,
        findNext: newSession,
        matchCase
      })
    } catch {
      publish({ pending: false, failed: true, total: 0, activeIndex: 0 })
    }
  }
  const onFound = ({ result }: Electron.FoundInPageEvent): void => {
    if (disposed || !active || result.requestId !== requestId) return
    publish({
      total: result.matches,
      activeIndex: Math.max(0, result.activeMatchOrdinal - 1),
      pending: !result.finalUpdate,
      failed: false
    })
  }
  const onStart = (): void => {
    ready = false
    requestId = undefined
    publish({ total: 0, activeIndex: 0, pending: active && Boolean(snapshot.query), failed: false })
  }
  const onReady = (): void => {
    if (disposed || snapshot.failed) return
    ready = true
    find(true)
  }
  const onFailure = (event: Electron.DidFailLoadEvent): void => {
    if (!event.isMainFrame || event.errorCode === -3) return
    ready = false
    requestId = undefined
    publish({ total: 0, activeIndex: 0, pending: false, failed: true })
  }
  view.addEventListener('found-in-page', onFound)
  view.addEventListener('did-start-loading', onStart)
  view.addEventListener('dom-ready', onReady)
  view.addEventListener('did-fail-load', onFailure)

  return {
    search(value: string, caseSensitive = false): void {
      if (disposed) return
      const query = value.trim() ? value : ''
      if (active && query === snapshot.query && caseSensitive === matchCase) return
      matchCase = caseSensitive
      active = true
      clear()
      publish({ query, total: 0, activeIndex: 0, pending: Boolean(query) && !snapshot.failed })
      if (query) find(true)
    },
    move(direction: 1 | -1): void {
      if (disposed || !active || snapshot.pending || !snapshot.total || snapshot.failed) return
      find(false, direction === 1)
    },
    close(): void {
      if (disposed || !active) return
      active = false
      clear()
      publish({ pending: false })
    },
    dispose(): void {
      disposed = true
      active = false
      clear()
      view.removeEventListener('found-in-page', onFound)
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('dom-ready', onReady)
      view.removeEventListener('did-fail-load', onFailure)
    }
  }
}

export type HtmlSearchEngine = ReturnType<typeof createHtmlSearchEngine>
