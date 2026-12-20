import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import BookmarkList from './BookmarkList'
import TreeGuides, { outlineGuides, treeIndent } from './TreeGuides'
import FileTree from './FileTree'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import {
  BookmarkIcon,
  BookmarkPlusIcon,
  Button,
  CloseIcon,
  FolderIcon,
  IconButton,
  OutlineIcon,
  RefreshIcon,
  SidebarIcon
} from './ui'

export interface Heading {
  id: string
  text: string
  level: number
}

export type SidebarTab = 'files' | 'outline' | 'bookmarks'

interface Props {
  headings: Heading[]
  /** Folder open in the Files tab, if any. */
  folder: string | null
  currentPath: string | null
  tab: SidebarTab
  onTabChange: (tab: SidebarTab) => void
  onPickFolder: () => void
  onCloseFolder: () => void
  /** A document is open that a bookmark can point into. */
  canBookmark: boolean
  activeHeadingId: string | null
  onSelect: (id: string) => void
  onToggle: () => void
  isMac: boolean
  width: number
  onWidthChange: (width: number) => void
}

export const MIN_SIDEBAR_WIDTH = 180
export const MAX_SIDEBAR_WIDTH = 480

/**
 * Full-height table-of-contents sidebar for the current markdown document —
 * spans the whole left edge (own top strip, own bottom), not just the area
 * below the toolbar, so the window has one continuous left column like
 * Arc/Notion rather than a toolbar that stretches across everything.
 */
export default function Sidebar({
  headings,
  folder,
  currentPath,
  tab,
  onTabChange,
  onPickFolder,
  onCloseFolder,
  canBookmark,
  activeHeadingId,
  onSelect,
  onToggle,
  isMac,
  width,
  onWidthChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [refresh, setRefresh] = useState(0)
  // Each tab needs something to show; Bookmarks is always there.
  const tabs: SidebarTab[] = [
    ...(folder !== null ? (['files'] as const) : []),
    ...(headings.length > 0 ? (['outline'] as const) : []),
    'bookmarks'
  ]
  const current = tabs.includes(tab) ? tab : tabs[0]
  const guides = outlineGuides(headings.map((h) => h.level))
  const minLevel = Math.min(...headings.map((h) => h.level))
  const draggingRef = useRef(false)
  const listRef = useRef<HTMLUListElement>(null)
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const list = listRef.current
    const item = activeRef.current
    if (!list || !item) return
    const reveal = (): void => {
      const viewport = list.getBoundingClientRect()
      const bounds = item.getBoundingClientRect()
      // Scroll only the TOC; scrollIntoView could also move the document or window.
      if (bounds.top < viewport.top + 4) list.scrollTop += bounds.top - viewport.top - 4
      else if (bounds.bottom > viewport.bottom - 4) {
        list.scrollTop += bounds.bottom - viewport.bottom + 4
      }
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(list)
    return () => resize.disconnect()
  }, [activeHeadingId, headings])

  useEffect(() => {
    const onMouseMove = (e: MouseEvent): void => {
      if (!draggingRef.current) return
      onWidthChange(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, e.clientX)))
    }
    const onMouseUp = (): void => {
      if (!draggingRef.current) return
      draggingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [onWidthChange])

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    draggingRef.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  return (
    <nav
      className={`relative flex h-full shrink-0 flex-col text-ui-body ${
        window.marky.tabbed ? '' : 'border-r border-line bg-panel/40'
      }`}
      style={{ width }}
    >
      {/* Clears the macOS traffic lights on the left and keeps the window
          draggable from here; same height as the toolbar so the divider
          lines up. The toggle sits at the right edge, next to the border
          with the content pane, so it reads as "close this panel". */}
      {/* Windows' tab bar already holds the sidebar toggle. */}
      {window.marky.tabbed ? (
        <div className="h-2 shrink-0" />
      ) : (
        <div
          className={`flex h-10 shrink-0 items-center justify-end ${isMac ? 'pl-16' : 'pl-1'} pr-1`}
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <IconButton
            onClick={onPickFolder}
            label={t('menu.openFolder')}
            title={t('menu.openFolder')}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <FolderIcon />
          </IconButton>
          <IconButton
            onClick={onToggle}
            label={t('viewer.closeSidebar')}
            title={t('viewer.closeSidebarHint', { shortcut: '⌘B' })}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <SidebarIcon active />
          </IconButton>
        </div>
      )}

      <div className="sidebar-toolbar">
        {tabs.map((id) => {
          const label = t(
            id === 'files'
              ? 'viewer.sidebarFiles'
              : id === 'outline'
                ? 'viewer.sidebarOutline'
                : 'viewer.sidebarBookmarks'
          )
          return (
            <IconButton
              key={id}
              size="sm"
              label={label}
              title={label}
              aria-pressed={id === current}
              onClick={() => onTabChange(id)}
            >
              {id === 'files' ? (
                <FolderIcon />
              ) : id === 'outline' ? (
                <OutlineIcon />
              ) : (
                <BookmarkIcon />
              )}
            </IconButton>
          )
        })}
        <span className="flex-1" />
        {current === 'bookmarks' && (
          <IconButton
            size="sm"
            disabled={!canBookmark}
            label={t('viewer.addBookmarkHere')}
            title={`${t('viewer.addBookmarkHere')} (${formatShortcut(SHORTCUTS.bookmark, isMac)})`}
            onClick={() => void window.marky.addBookmark('')}
          >
            <BookmarkPlusIcon />
          </IconButton>
        )}
        {current === 'files' && folder !== null && (
          <>
            <IconButton
              size="sm"
              label={t('viewer.refreshFolder')}
              title={t('viewer.refreshFolder')}
              onClick={() => setRefresh((n) => n + 1)}
            >
              <RefreshIcon />
            </IconButton>
            <IconButton
              size="sm"
              label={t('viewer.closeFolder')}
              title={t('viewer.closeFolder')}
              onClick={onCloseFolder}
            >
              <CloseIcon />
            </IconButton>
          </>
        )}
      </div>

      {current === 'files' && folder !== null ? (
        <FileTree
          root={folder}
          currentPath={currentPath}
          refresh={refresh}
          onOpen={(path) => void window.marky.openPath(path)}
        />
      ) : current === 'bookmarks' ? (
        <BookmarkList />
      ) : (
        <ul ref={listRef} className="sidebar-list">
          {headings.map((h, i) => (
            <li key={`${h.id}-${i}`}>
              <Button
                ref={h.id === activeHeadingId ? activeRef : undefined}
                size="none"
                onClick={() => onSelect(h.id)}
                aria-current={h.id === activeHeadingId ? 'location' : undefined}
                title={h.text}
                className="sidebar-row truncate"
                style={{ paddingLeft: treeIndent(h.level - minLevel) }}
              >
                <TreeGuides continues={guides[i]} />
                {h.text || t('viewer.untitledHeading')}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {/* Drag handle: centered on the border, grabbable a couple px either
          side of it. Needs no-drag since it overlaps the draggable strip. */}
      <div
        onMouseDown={startResize}
        className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <div className="mx-auto h-full w-px bg-transparent transition hover:bg-focus/60 active:bg-focus" />
      </div>
    </nav>
  )
}
