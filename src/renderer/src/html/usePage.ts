import { useEffect, useState } from 'react'
import type { PageReady } from '../../../shared/page'

/** The open HTML page, Office file or e-book as the script inside it sees it. */
export function usePage(
  path: string | null,
  url: string | null
): { ready: PageReady | null; headingId: string | null } {
  const [ready, setReady] = useState<PageReady | null>(null)
  const [headingId, setHeadingId] = useState<string | null>(null)
  useEffect(() => {
    setReady(null)
    setHeadingId(null)
    if (!path) return
    const offs = [
      window.marky.onPageReady((page) => page.path === path && setReady(page)),
      window.marky.onPageHeading((of, id) => of === path && setHeadingId(id))
    ]
    return () => offs.forEach((off) => off())
  }, [path, url])
  return { ready, headingId }
}
