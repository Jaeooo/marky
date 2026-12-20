import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bookmark } from '../../../shared/bookmark'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import { BookmarkPlusIcon, Button, IconButton } from './ui'

const basename = (p: string): string => p.split(/[/\\]/).pop() ?? p
const isMac = navigator.platform.toLowerCase().includes('mac')

export default function BookmarkList({ canAdd }: { canAdd: boolean }): JSX.Element {
  const { t } = useTranslation()
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])

  useEffect(() => {
    void window.marky.listBookmarks().then(setBookmarks)
    return window.marky.onBookmarksUpdated(setBookmarks)
  }, [])

  return (
    <>
      <div className="shrink-0 px-2 pb-1">
        <IconButton
          size="sm"
          disabled={!canAdd}
          label={t('viewer.addBookmarkHere')}
          title={`${t('viewer.addBookmarkHere')} (${formatShortcut(SHORTCUTS.bookmark, isMac)})`}
          onClick={() => void window.marky.addBookmark('')}
        >
          <BookmarkPlusIcon />
        </IconButton>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-3">
        {bookmarks.length === 0 && (
          <li className="px-3 py-1 text-muted">
            {t('viewer.noBookmarks', { shortcut: formatShortcut(SHORTCUTS.bookmark, isMac) })}
          </li>
        )}
        {bookmarks.map((bookmark) => (
          <li key={bookmark.id} className="group flex items-stretch">
            <Button
              size="none"
              onClick={() => void window.marky.openBookmark(bookmark.id)}
              title={bookmark.path}
              className="min-w-0 flex-1 rounded-none px-3 py-1 text-left"
            >
              <span className="block truncate">{basename(bookmark.path)}</span>
              {(bookmark.label || bookmark.position.page) && (
                <span className="block truncate text-ui-caption text-muted">
                  {[bookmark.position.page && `p. ${bookmark.position.page}`, bookmark.label]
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
