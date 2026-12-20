import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FolderEntry } from '../../../shared/folder'
import { Button } from './ui'

interface Props {
  root: string
  currentPath: string | null
  /** Bumps when the reader asks for a refresh. */
  refresh: number
  onOpen: (path: string) => void
}

// `null`: unreadable. Missing: not loaded yet.
type Listing = Map<string, FolderEntry[] | null>

export default function FileTree({ root, currentPath, refresh, onOpen }: Props): JSX.Element {
  const { t } = useTranslation()
  const [listing, setListing] = useState<Listing>(new Map())
  const [open, setOpen] = useState<Set<string>>(new Set([root]))

  const load = useCallback((dir: string) => {
    void window.marky.listFolder(dir).then((entries) => {
      setListing((current) => new Map(current).set(dir, entries))
    })
  }, [])

  // A new folder or a refresh starts over from the top level and the folders still open.
  useEffect(() => {
    setListing(new Map())
    setOpen((current) => (current.has(root) ? current : new Set([root])))
  }, [root, refresh])
  useEffect(() => {
    for (const dir of open) if (!listing.has(dir)) load(dir)
  }, [open, listing, load])

  const toggle = (dir: string): void =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(dir)) next.add(dir)
      return next
    })

  const rows = (dir: string, depth: number): JSX.Element[] => {
    const entries = listing.get(dir)
    if (entries === undefined) return []
    if (entries === null || entries.length === 0) {
      return [
        <li
          key={`${dir}-note`}
          className="px-3 py-1 text-muted"
          style={{ paddingLeft: `${0.75 + depth * 0.75}rem` }}
        >
          {t(entries === null ? 'viewer.folderUnreadable' : 'viewer.folderEmpty')}
        </li>
      ]
    }
    return entries.flatMap((entry) => [
      <li key={entry.path}>
        <Button
          size="none"
          onClick={() => (entry.directory ? toggle(entry.path) : onOpen(entry.path))}
          aria-current={entry.path === currentPath ? 'location' : undefined}
          aria-expanded={entry.directory ? open.has(entry.path) : undefined}
          title={entry.path}
          className="block w-full truncate rounded-none px-3 py-1 text-left"
          style={{ paddingLeft: `${0.75 + depth * 0.75}rem` }}
        >
          {entry.directory ? (open.has(entry.path) ? '▾ ' : '▸ ') : ''}
          {entry.name}
        </Button>
      </li>,
      ...(entry.directory && open.has(entry.path) ? rows(entry.path, depth + 1) : [])
    ])
  }

  return <ul className="min-h-0 flex-1 overflow-y-auto pb-3">{rows(root, 0)}</ul>
}
