import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bookmark } from '../../../shared/bookmark'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import { Button } from './ui'

const basename = (p: string): string => p.split(/[/\\]/).pop() ?? p
const isMac = navigator.platform.toLowerCase().includes('mac')

export default function BookmarkList(): JSX.Element {
  const { t } = useTranslation()
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])

  useEffect(() => {
    void window.marky.listBookmarks().then(setBookmarks)
    return window.marky.onBookmarksUpdated(setBookmarks)
  }, [])

  return (
    <>
      <ul className="sidebar-list">
        {bookmarks.length === 0 && (
          <li className="sidebar-note">
            {t('viewer.noBookmarks', { shortcut: formatShortcut(SHORTCUTS.bookmark, isMac) })}
          </li>
        )}
        {bookmarks.map((bookmark) => (
          <li key={bookmark.id} className="group flex items-stretch">
            <Button
              size="none"
              onClick={() => void window.marky.openBookmark(bookmark.id)}
              title={bookmark.path}
              className="sidebar-row min-w-0 flex-1"
            >
              <span className="block truncate">{basename(bookmark.path)}</span>
              {(bookmark.label || bookmark.position.page) && (
                <span className="block truncate text-ui-caption text-muted">
                  {[
                    bookmark.position.page && `p. ${bookmark.pageLabel ?? bookmark.position.page}`,
                    bookmark.label
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </Button>
            <Button
              size="none"
              onClick={() => void window.marky.removeBookmark(bookmark.id)}
              aria-label={t('viewer.removeBookmark')}
              title={t('viewer.removeBookmark')}
              className="rounded-none px-2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
            >
              ×
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}
