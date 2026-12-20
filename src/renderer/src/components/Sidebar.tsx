import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import FileTree from './FileTree'
import { Button, IconButton, SidebarIcon } from './ui'

export interface Heading {
  id: string
  text: string
  level: number
}

export type SidebarTab = 'files' | 'outline'

interface Props {
  headings: Heading[]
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
  activeHeadingId,
  onSelect,
  onToggle,
  isMac,
  width,
  onWidthChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [refresh, setRefresh] = useState(0)
  // Files needs a folder and Outline needs headings; with only one of them there is nothing to switch.
  const showFiles = folder !== null && (tab === 'files' || headings.length === 0)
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
            onClick={onToggle}
            label={t('viewer.closeSidebar')}
            title={t('viewer.closeSidebarHint', { shortcut: '⌘B' })}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <SidebarIcon active />
          </IconButton>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1 px-2 pb-1">
        {folder === null ? (
          <Button size="none" className="px-1.5 py-0.5" onClick={onPickFolder}>
            {t('viewer.openFolderButton')}
          </Button>
        ) : (
          <>
            {headings.length > 0 && (
              <>
                {(['files', 'outline'] as const).map((id) => (
                  <Button
                    key={id}
                    size="none"
                    onClick={() => onTabChange(id)}
                    aria-pressed={(id === 'files') === showFiles}
                    className="rounded-control px-2 py-0.5"
                  >
                    {t(id === 'files' ? 'viewer.sidebarFiles' : 'viewer.sidebarOutline')}
                  </Button>
                ))}
              </>
            )}
            {showFiles && (
              <>
                <span className="min-w-0 flex-1 truncate text-muted" title={folder}>
                  {headings.length === 0 ? folder.split(/[/\\]/).pop() : ''}
                </span>
                <Button
                  size="none"
                  className="px-1.5 py-0.5"
                  onClick={() => setRefresh((n) => n + 1)}
                >
                  {t('viewer.refreshFolder')}
                </Button>
                <Button size="none" className="px-1.5 py-0.5" onClick={onCloseFolder}>
                  {t('viewer.closeFolder')}
                </Button>
              </>
            )}
          </>
        )}
      </div>

      {showFiles && folder !== null ? (
        <FileTree
          root={folder}
          currentPath={currentPath}
          refresh={refresh}
          onOpen={(path) => void window.marky.openPath(path)}
        />
      ) : (
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto pb-3">
          {headings.map((h, i) => (
            <li key={`${h.id}-${i}`}>
              <Button
                ref={h.id === activeHeadingId ? activeRef : undefined}
                size="none"
                onClick={() => onSelect(h.id)}
                aria-current={h.id === activeHeadingId ? 'location' : undefined}
                title={h.text}
                className="block w-full truncate rounded-none px-3 py-1 text-left"
                style={{ paddingLeft: `${0.75 + (h.level - minLevel) * 0.75}rem` }}
              >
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
