import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FolderMatch, FolderSort } from '../../../shared/folder'
import { shortDates } from '../folder/folder-list'
import { useFolderListing } from '../folder/useFolderListing'
import TreeGuides, { treeIndent } from './TreeGuides'
import { Button, TextInput } from './ui'

interface Props {
  root: string
  currentPath: string | null
  /** Bumps when the reader asks for a refresh. */
  refresh: number
  sort: FolderSort
  /** Whether changes on disk are noticed; without that the reader needs a refresh button. */
  onWatching: (watching: boolean) => void
  onOpen: (path: string) => void
}

export default function FileTree({
  root,
  currentPath,
  refresh,
  sort,
  onWatching,
  onOpen
}: Props): JSX.Element {
  const { t, i18n } = useTranslation()
  const list = useRef<HTMLUListElement>(null)
  const { listing, open, toggle } = useFolderListing(root, sort, refresh, list, onWatching)
  const date = shortDates(i18n.language)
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

  // `chain`: whether each branch from depth 1 down goes on below, for the guide lines.
  const rows = (dir: string, depth: number, chain: boolean[]): JSX.Element[] => {
    const entries = listing.get(dir)
    if (entries === undefined) return []
    if (entries === null || entries.length === 0) {
      return [
        <li key={`${dir}-note`} className="sidebar-note" style={{ paddingLeft: treeIndent(depth) }}>
          {t(entries === null ? 'viewer.folderUnreadable' : 'viewer.folderEmpty')}
        </li>
      ]
    }
    return entries.flatMap((entry, index) => {
      const flags = depth === 0 ? [] : [...chain, index < entries.length - 1]
      const dated = !entry.directory && entry.modified !== undefined
      return [
        <li key={entry.path}>
          <Button
            size="none"
            onClick={() => (entry.directory ? toggle(entry.path) : onOpen(entry.path))}
            aria-current={entry.path === currentPath ? 'location' : undefined}
            aria-expanded={entry.directory ? open.has(entry.path) : undefined}
            title={entry.path}
            className={`sidebar-row ${dated ? 'sidebar-row--dated' : 'truncate'}`}
            style={{ paddingLeft: treeIndent(depth) }}
          >
            <TreeGuides continues={flags} />
            {entry.directory ? (open.has(entry.path) ? '▾ ' : '▸ ') : ''}
            {dated ? <span className="min-w-0 flex-1 truncate">{entry.name}</span> : entry.name}
            {dated && <span className="sidebar-date">{date(entry.modified!)}</span>}
          </Button>
        </li>,
        ...(entry.directory && open.has(entry.path) ? rows(entry.path, depth + 1, flags) : [])
      ]
    })
  }

  const searching = query.trim() !== ''
  return (
    <>
      <div className="sidebar-field">
        <TextInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('viewer.searchFolder')}
          aria-label={t('viewer.searchFolder')}
        />
      </div>
      <ul ref={list} className="sidebar-list" style={{ overflowAnchor: 'none' }}>
        {!searching ? (
          rows(root, 0, [])
        ) : matches === null ? null : matches.length === 0 ? (
          <li className="sidebar-note">{t('viewer.searchFolderEmpty')}</li>
        ) : (
          matches.map((match) => (
            <li key={match.path}>
              <Button
                size="none"
                onClick={() => onOpen(match.path)}
                title={match.path}
                className="sidebar-row"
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
