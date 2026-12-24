import { useEffect, useRef, type RefObject } from 'react'
import { firstLines, type Cover } from '../../../shared/cover'

/** The document comes first: its cover waits this long, and a file only leafed past gets none. */
const DELAY_MS = 500

/**
 * Keeps the home screen's cover of the open document. `make` returns null while there is nothing
 * to show yet. `version` is a new object each time the document is read from disk.
 */
export function useCover(
  path: string | undefined,
  version: object | null,
  make: () => Cover | null | Promise<Cover | null>
): void {
  const makeRef = useRef(make)
  makeRef.current = make
  const done = useRef<{ path: string; version: object } | null>(null)
  useEffect(() => {
    if (!path || !version || done.current?.version === version) return
    let timer: ReturnType<typeof setTimeout>
    let cancelled = false
    const run = async (): Promise<void> => {
      // The same document read again has changed on disk, so what is stored is out of date.
      const wanted = done.current?.path === path || (await window.marky.coverWanted(path))
      if (cancelled) return
      const cover = wanted ? await makeRef.current() : null
      if (cancelled) return
      if (wanted && !cover) {
        timer = setTimeout(attempt, DELAY_MS)
        return
      }
      done.current = { path, version }
      if (cover) window.marky.saveCover(path, cover)
    }
    // A page that cannot be drawn, or a document closed meanwhile: there is no cover.
    const attempt = (): void => void run().catch(() => undefined)
    timer = setTimeout(attempt, DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [path, version])
}

/** Markdown, text and code. */
export function useTextCover(
  articleRef: RefObject<HTMLElement>,
  file: { path: string } | null
): void {
  useCover(file?.path, file, () => (articleRef.current ? firstLines(articleRef.current) : null))
}
