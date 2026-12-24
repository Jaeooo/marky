import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Highlight as SavedHighlight } from '../../../shared/highlight'
import BookmarkList from './BookmarkList'
import HighlightList from './HighlightList'
import TreeGuides, { outlineGuides, treeIndent } from './TreeGuides'
import FileTree from './FileTree'
import ResizeEdge from './ResizeEdge'
import {
  BookmarkIcon,
  Button,
  CloseIcon,
  FolderIcon,
  HighlightIcon,
  IconButton,
  OutlineIcon,
  PagesIcon,
  RefreshIcon,
  SidebarIcon
} from './ui'

export interface Heading {
  id: string
  text: string
  level: number
  /** Told from the look of a PDF's text, so it may be wrong. */
  guessed?: boolean
}

export type SidebarTab = 'files' | 'outline' | 'pages' | 'highlights' | 'bookmarks'

interface Props {
  headings: Heading[]
  /** The document's highlights, in reading order. */
  highlights: SavedHighlight[]
  onHighlight: (id: string) => void
  /** A PDF is open: the Pages tab is a place for its list, which PdfView draws. */
  pdf: boolean
  onPagesSlot: (slot: HTMLElement | null) => void
  /** Folder open in the Files tab, if any. */
  folder: string | null
  currentPath: string | null
  tab: SidebarTab
  onTabChange: (tab: SidebarTab) => void
  onPickFolder: () => void
  onCloseFolder: () => void
  activeHeadingId: string | null
  onSelect: (id: string) => void
  onToggle: () => void
  isMac: boolean
  width: number
  onWidthChange: (width: number) => void
}

export const MIN_SIDEBAR_WIDTH = 180
export const MAX_SIDEBAR_WIDTH = 480
/** Windows: the icon column left of the sidebar, shown open or closed. */
export const SIDEBAR_RAIL_WIDTH = 44

/** The tabs that have something to show; Bookmarks is always there. */
export function sidebarTabs(
  folder: string | null,
  headings: Heading[],
  highlights: SavedHighlight[],
  pdf: boolean
): SidebarTab[] {
  return [
    ...(folder !== null ? (['files'] as const) : []),
    ...(headings.length > 0 ? (['outline'] as const) : []),
    ...(pdf ? (['pages'] as const) : []),
    ...(highlights.length > 0 ? (['highlights'] as const) : []),
    'bookmarks'
  ]
}

/**
 * The chosen tab, or the first one while that has nothing to show. A guessed outline comes
 * late, so it is not the first one: the open panel would change under the reader.
 */
export function shownTab(tabs: SidebarTab[], chosen: SidebarTab, headings: Heading[]): SidebarTab {
  if (tabs.includes(chosen)) return chosen
  return tabs.find((tab) => tab !== 'outline' || !headings[0].guessed) ?? tabs[0]
}

const TAB_LABEL_KEYS: Record<SidebarTab, string> = {
  files: 'viewer.sidebarFiles',
  outline: 'viewer.sidebarOutline',
  pages: 'viewer.sidebarPages',
  highlights: 'viewer.sidebarHighlights',
  bookmarks: 'viewer.sidebarBookmarks'
}

function TabIcon({ tab }: { tab: SidebarTab }): JSX.Element {
  if (tab === 'files') return <FolderIcon />
  if (tab === 'outline') return <OutlineIcon />
  if (tab === 'pages') return <PagesIcon />
  return tab === 'highlights' ? <HighlightIcon /> : <BookmarkIcon />
}

/**
 * Windows: the sidebar's tabs as a column of icons along the window's left edge. It
 * stays when the sidebar is closed; a tab opens the sidebar on it, and the open tab
 * closes it.
 */
export function SidebarRail({
  tabs,
  current,
  open,
  onSelect
}: {
  tabs: SidebarTab[]
  current: SidebarTab
  open: boolean
  onSelect: (tab: SidebarTab) => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    // pt-1: the first 32px icon centers on the document toolbar's 40px row beside it.
    <div
      className="flex shrink-0 flex-col items-center gap-1 pt-1"
      style={{ width: SIDEBAR_RAIL_WIDTH }}
    >
      {tabs.map((id) => (
        <IconButton
          key={id}
          label={t(TAB_LABEL_KEYS[id])}
          title={t(TAB_LABEL_KEYS[id])}
          aria-pressed={open && id === current}
          onClick={() => onSelect(id)}
        >
          <TabIcon tab={id} />
        </IconButton>
      ))}
    </div>
  )
}

/**
 * Full-height table-of-contents sidebar for the current markdown document —
 * spans the whole left edge (own top strip, own bottom), not just the area
 * below the toolbar, so the window has one continuous left column like
 * Arc/Notion rather than a toolbar that stretches across everything.
 */
export default function Sidebar({
  headings,
  highlights,
  onHighlight,
  pdf,
  onPagesSlot,
  folder,
  currentPath,
  tab,
  onTabChange,
  onPickFolder,
  onCloseFolder,
  activeHeadingId,
  onSelect,
  onToggle,
  isMac,
  width,
  onWidthChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [refresh, setRefresh] = useState(0)
  const tabs = sidebarTabs(folder, headings, highlights, pdf)
  const current = shownTab(tabs, tab, headings)
  const guides = outlineGuides(headings.map((h) => h.level))
  const minLevel = Math.min(...headings.map((h) => h.level))
  const navRef = useRef<HTMLElement>(null)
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

  // From the sidebar's own left edge: on Windows the icon rail sits before it.
  const resizeTo = (x: number): void => {
    const left = navRef.current?.getBoundingClientRect().left ?? 0
    onWidthChange(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, x - left)))
  }

  return (
    <nav
      ref={navRef}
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
        {/* Windows: the rail holds the tabs, so the panel names the open one. */}
        {window.marky.tabbed ? (
          <span className="sidebar-title">{t(TAB_LABEL_KEYS[current])}</span>
        ) : (
          tabs.map((id) => (
            <IconButton
              key={id}
              size="sm"
              label={t(TAB_LABEL_KEYS[id])}
              title={t(TAB_LABEL_KEYS[id])}
              aria-pressed={id === current}
              onClick={() => onTabChange(id)}
            >
              <TabIcon tab={id} />
            </IconButton>
          ))
        )}
        <span className="flex-1" />
        {current === 'outline' && headings[0].guessed && (
          <span
            className="truncate px-1 text-ui-caption text-muted"
            title={t('viewer.guessedOutlineHint')}
          >
            {t('viewer.guessedOutline')}
          </span>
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
      ) : current === 'pages' ? (
        <div key="pages" ref={onPagesSlot} className="sidebar-list" />
      ) : current === 'highlights' ? (
        <HighlightList highlights={highlights} onSelect={onHighlight} />
      ) : (
        <ul ref={listRef} className="sidebar-list">
          {headings.map((h, i) => (
            <li key={`${h.id}-${i}`}>
              <Button
                ref={h.id === activeHeadingId ? activeRef : undefined}
                size="none"
                onClick={() => onSelect(h.id)}
                aria-current={h.id === activeHeadingId ? 'location' : undefined}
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

      <ResizeEdge side="left" onDrag={resizeTo} />
    </nav>
  )
}
