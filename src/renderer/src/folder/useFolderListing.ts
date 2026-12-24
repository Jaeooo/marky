import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { FolderSort } from '../../../shared/folder'
import { shownFolders, withEntries, type Listing } from './folder-list'
import { holdPlace } from './hold-place'

/** Whether the list can be seen: not in a hidden tab, a minimized window or a closed sidebar. */
function useOnScreen(list: RefObject<HTMLElement>): boolean {
  const [pageVisible, setPageVisible] = useState(document.visibilityState === 'visible')
  const [inView, setInView] = useState(true)
  useEffect(() => {
    const change = (): void => setPageVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', change)
    // A closed sidebar stays in the page, with no width. It still touches the view then,
    // which counts as in it without a threshold.
    const observer = new IntersectionObserver(
      (entries) => setInView(entries[entries.length - 1].isIntersecting),
      { threshold: 0.01 }
    )
    if (list.current) observer.observe(list.current)
    return () => {
      document.removeEventListener('visibilitychange', change)
      observer.disconnect()
    }
  }, [list])
  return pageVisible && inView
}

/**
 * The folders in the sidebar, read again when they change on disk. The rows on screen stay
 * until the new list is there. `refresh` bumps when the reader asks to read them again.
 */
export function useFolderListing(
  root: string,
  sort: FolderSort,
  refresh: number,
  list: RefObject<HTMLElement>,
  onWatching: (watching: boolean) => void
): { listing: Listing; open: ReadonlySet<string>; toggle: (dir: string) => void } {
  const [listing, setListing] = useState<Listing>(new Map())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const onScreen = useOnScreen(list)
  /** The latest read of each folder: an older answer that comes later is dropped. */
  const reads = useRef(new Map<string, number>())
  /** The folders on screen that are read and watched; empty makes all be read again. */
  const current = useRef<string[]>([])
  /** Puts the view and the focus back after an update. */
  const restore = useRef<(() => void) | null>(null)

  const read = useCallback(
    (dir: string) => {
      const run = (reads.current.get(dir) ?? 0) + 1
      reads.current.set(dir, run)
      void window.marky.listFolder(dir, sort).then((entries) => {
        if (reads.current.get(dir) !== run) return
        restore.current = list.current && holdPlace(list.current)
        setListing((before) => withEntries(before, dir, entries))
      })
    },
    [sort, list]
  )

  useLayoutEffect(() => {
    restore.current?.()
    restore.current = null
  }, [listing])

  // Another order starts at its top: the newest files are there.
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [sort, list])

  useEffect(() => {
    current.current = []
  }, [root, read, refresh])

  const shown = onScreen ? shownFolders(root, open, listing) : []
  // As text, so that the effect runs when the paths change, not at every render.
  const key = JSON.stringify(shown)
  useEffect(() => {
    const dirs = JSON.parse(key) as string[]
    // Watched before it is read, so that no change falls in between.
    void window.marky.watchFolders(dirs, sort).then((ok) => dirs.length && onWatching(ok))
    for (const dir of dirs) if (!current.current.includes(dir)) read(dir)
    current.current = dirs
  }, [key, sort, read, refresh, onWatching])

  useEffect(
    () =>
      window.marky.onFolderChanged(({ dirs, watching }) => {
        dirs.forEach(read)
        onWatching(watching)
      }),
    [read, onWatching]
  )
  useEffect(() => () => void window.marky.watchFolders([], 'name'), [])

  const toggle = useCallback(
    (dir: string) =>
      setOpen((before) => {
        const next = new Set(before)
        if (!next.delete(dir)) next.add(dir)
        return next
      }),
    []
  )
  return { listing, open, toggle }
}
