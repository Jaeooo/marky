import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FolderEntry, FolderMatch } from '../../../shared/folder'
import { Button, TextInput } from './ui'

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
  const [query, setQuery] = useState('')
  // `null` while a search is running.
  const [matches, setMatches] = useState<FolderMatch[] | null>([])

  useEffect(() => {
    if (!query.trim()) {
      setMatches([])
      return
    }
    setMatches(null)
    let stale = false
    const timer = setTimeout(() => {
      void window.marky.searchFolder(root, query).then((found) => {
        if (!stale) setMatches(found)
      })
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [root, query, refresh])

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

  const searching = query.trim() !== ''
  return (
    <>
      <div className="shrink-0 px-2 pb-1">
        <TextInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('viewer.searchFolder')}
          aria-label={t('viewer.searchFolder')}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-3">
        {!searching ? (
          rows(root, 0)
        ) : matches === null ? null : matches.length === 0 ? (
          <li className="px-3 py-1 text-muted">{t('viewer.searchFolderEmpty')}</li>
        ) : (
          matches.map((match) => (
            <li key={match.path}>
              <Button
                size="none"
                onClick={() => onOpen(match.path)}
                title={match.path}
                className="block w-full rounded-none px-3 py-1 text-left"
              >
                <span className="block truncate">{match.name}</span>
                {match.snippet && (
                  <span className="block truncate text-ui-caption text-muted">
                    {match.line}: {match.snippet}
                  </span>
                )}
              </Button>
            </li>
          ))
        )}
      </ul>
    </>
  )
}
