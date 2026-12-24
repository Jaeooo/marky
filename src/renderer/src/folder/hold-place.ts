/**
 * Remember what the reader sees of a scrolling list before its rows change. The returned
 * function, called right after the change, puts the view and the focus back. The browser's
 * own scroll anchoring loses its row when React moves many rows for one.
 */
export function holdPlace(list: HTMLElement): () => void {
  const rows = [...list.querySelectorAll('button')]
  const focused = rows.indexOf(document.activeElement as HTMLButtonElement)
  const topOf = (row: HTMLElement): number => row.getBoundingClientRect().top
  const view = list.getBoundingClientRect()
  const seen =
    list.scrollTop > 0
      ? rows
          .map((row) => ({ row, at: topOf(row) }))
          .filter(({ row, at }) => at + row.offsetHeight > view.top && at < view.bottom)
      : []
  return () => {
    // The shortest way any of them went: nothing when some stayed, and a row that itself
    // went elsewhere is not followed.
    const by = seen
      .filter(({ row }) => row.isConnected)
      .map(({ row, at }) => topOf(row) - at)
      .reduce((least, way) => (Math.abs(way) < Math.abs(least) ? way : least), Infinity)
    if (Number.isFinite(by)) list.scrollTop += by
    // The focused row is gone: the one in its place has the focus, not the page.
    if (focused >= 0 && !rows[focused].isConnected) {
      const left = list.querySelectorAll('button')
      left[Math.min(focused, left.length - 1)]?.focus({ preventScroll: true })
    }
  }
}
