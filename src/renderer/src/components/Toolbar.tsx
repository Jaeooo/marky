import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { ZoomAction } from '../../../shared/zoom'
import type { NavigationDirection, NavigationState } from '../../../shared/navigation'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import {
  BookmarkIcon,
  BookmarkPlusIcon,
  Button,
  ChevronLeftIcon,
  IconButton,
  MinusIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SidebarIcon,
  AskIcon,
  SunIcon
} from './ui'
import { useFocusBar } from '../focus/focus-mode'
import './Toolbar.css'

interface Props {
  title: string
  dark: boolean
  isMac: boolean
  onToggleTheme: () => void
  showSidebarToggle: boolean
  reserveLeftInset: boolean
  onToggleSidebar: () => void
  zoom?: number
  canZoomOut: boolean
  canZoomIn: boolean
  onZoom: (action: ZoomAction) => void
  settingsOpen: boolean
  onToggleSettings: () => void
  showDivider?: boolean
  onFind?: () => void
  /** Bookmark the reading spot, or remove its bookmark; absent for documents that cannot be bookmarked. */
  onBookmark?: () => void
  /** The reading spot has a bookmark: the button shows filled and removes it. */
  bookmarked?: boolean
  findOpen?: boolean
  /** Show or hide the agent panel; absent where there is no document to ask about. */
  onToggleAgent?: () => void
  agentOpen?: boolean
  navigation?: NavigationState
  onNavigate?: (direction: NavigationDirection) => void
  /** Takes the element where the document's view writes how far the reader is. */
  onProgressSlot?: (slot: HTMLElement | null) => void
}

/**
 * Thin draggable strip: sidebar toggle (only when the sidebar isn't already
 * on screen owning that corner — see Sidebar.tsx), current file name, plus a
 * document zoom and light/dark toggle. File opening lives in the native menu.
 */
export default function Toolbar({
  title,
  dark,
  isMac,
  onToggleTheme,
  showSidebarToggle,
  reserveLeftInset,
  onToggleSidebar,
  zoom,
  canZoomOut,
  canZoomIn,
  onZoom,
  settingsOpen,
  onToggleSettings,
  onFind,
  onBookmark,
  onToggleAgent,
  agentOpen,
  bookmarked = false,
  findOpen = false,
  navigation,
  onNavigate,
  onProgressSlot,
  showDivider = true
}: Props): JSX.Element {
  const { t } = useTranslation()
  const focusBar = useFocusBar(0)
  const toolbarRef = useRef<HTMLElement>(null)
  const leadingRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const leading = leadingRef.current
    const actions = actionsRef.current
    if (!toolbar || !leading || !actions) return

    // Reserve the larger side on both ends so controls never shift the title's center.
    const updateTitleSpace = (): void => {
      const bounds = toolbar.getBoundingClientRect()
      const left = leading.getBoundingClientRect().right - bounds.left
      const right = bounds.right - actions.getBoundingClientRect().left
      toolbar.style.setProperty(
        '--toolbar-title-inset',
        `${Math.ceil(Math.max(left, right)) + 12}px`
      )
    }
    updateTitleSpace()
    const observer = new ResizeObserver(updateTitleSpace)
    observer.observe(toolbar)
    observer.observe(leading)
    observer.observe(actions)
    return () => observer.disconnect()
  }, [])

  return (
    <header
      {...focusBar}
      ref={toolbarRef}
      className={`document-toolbar flex h-10 shrink-0 items-center px-2 ${showDivider ? 'border-b border-line' : ''}`}
      style={{ WebkitAppRegion: 'drag', ...focusBar.style } as React.CSSProperties}
    >
      {/* When the sidebar isn't showing, this strip owns the corner and
          needs to clear the macOS traffic lights. */}
      <div
        ref={leadingRef}
        className={`flex shrink-0 items-center gap-1 ${reserveLeftInset ? (isMac ? 'pl-16' : 'pl-1') : ''}`}
      >
        {onNavigate && !window.marky.tabbed && (
          <div className="flex" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <IconButton
              onClick={() => onNavigate('back')}
              disabled={!navigation?.canGoBack}
              label={t('navigation.back')}
              title={`${t('navigation.back')} (${formatShortcut(SHORTCUTS.back, isMac)})`}
            >
              <ChevronLeftIcon />
            </IconButton>
            <IconButton
              onClick={() => onNavigate('forward')}
              disabled={!navigation?.canGoForward}
              label={t('navigation.forward')}
              title={`${t('navigation.forward')} (${formatShortcut(SHORTCUTS.forward, isMac)})`}
            >
              <ChevronLeftIcon className="rotate-180" />
            </IconButton>
          </div>
        )}
        {showSidebarToggle && !window.marky.tabbed && (
          <IconButton
            onClick={onToggleSidebar}
            label={t('viewer.openSidebar')}
            title={t('viewer.openSidebarHint', { shortcut: '⌘B' })}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <SidebarIcon active={false} />
          </IconButton>
        )}
      </div>

      {/* The title is centered on its own, so whatever is written here moves nothing. */}
      <div className="document-toolbar-progress pl-2 text-ui-caption tabular-nums text-subtle">
        <span ref={onProgressSlot} />
      </div>

      <div
        className="document-toolbar-title truncate text-center text-ui-caption text-subtle"
        title={title}
      >
        {title}
      </div>

      <div
        ref={actionsRef}
        className="document-toolbar-actions ml-auto flex min-w-0 items-center gap-3"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {zoom !== undefined && (
          <div className="document-toolbar-zoom flex shrink-0 items-center rounded-control border border-control-line px-0.5">
            <IconButton
              size="sm"
              onClick={() => onZoom('out')}
              disabled={!canZoomOut}
              label={t('viewer.zoomOut')}
              title={`${t('viewer.zoomOut')} (${isMac ? '⌘' : 'Ctrl+'}−)`}
            >
              <MinusIcon />
            </IconButton>
            <Button
              size="none"
              onClick={() => onZoom('reset')}
              aria-label={t('viewer.zoomLevel', { percent: Math.round(zoom * 100) })}
              title={`${t('viewer.zoomReset')} (${isMac ? '⌘' : 'Ctrl+'}0)`}
              className="h-6 w-12 text-ui-caption tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </Button>
            <IconButton
              size="sm"
              onClick={() => onZoom('in')}
              disabled={!canZoomIn}
              label={t('viewer.zoomIn')}
              title={`${t('viewer.zoomIn')} (${isMac ? '⌘' : 'Ctrl+'}+)`}
            >
              <PlusIcon />
            </IconButton>
          </div>
        )}
        {onFind && (
          <IconButton
            onClick={onFind}
            label={t('search.title')}
            aria-pressed={findOpen}
            title={t('search.openHint', { shortcut: isMac ? '⌘F' : 'Ctrl+F' })}
          >
            <SearchIcon />
          </IconButton>
        )}
        {onBookmark && (
          <IconButton
            onClick={onBookmark}
            label={t(bookmarked ? 'viewer.removeBookmark' : 'viewer.addBookmarkHere')}
            aria-pressed={bookmarked}
            title={`${t(bookmarked ? 'viewer.removeBookmark' : 'viewer.addBookmarkHere')} (${formatShortcut(SHORTCUTS.bookmark, isMac)})`}
          >
            {bookmarked ? <BookmarkIcon filled /> : <BookmarkPlusIcon />}
          </IconButton>
        )}
        {onToggleAgent && (
          <IconButton
            onClick={onToggleAgent}
            label={t('agent.title')}
            aria-pressed={agentOpen}
            title={`${t('agent.title')} (${formatShortcut(SHORTCUTS.agent, isMac)})`}
          >
            <AskIcon />
          </IconButton>
        )}
        {/* Windows: theme and settings sit in the tab bar, beside the window controls. */}
        {!window.marky.tabbed && (
          <>
            <IconButton
              onClick={onToggleTheme}
              className="document-toolbar-secondary"
              label={dark ? t('viewer.lightMode') : t('viewer.darkMode')}
              title={
                dark
                  ? t('viewer.lightModeHint', { shortcut: '⌘⇧L' })
                  : t('viewer.darkModeHint', { shortcut: '⌘⇧L' })
              }
            >
              {dark ? <SunIcon /> : <MoonIcon />}
            </IconButton>
            <IconButton
              onClick={onToggleSettings}
              className="document-toolbar-secondary"
              label={t('settings.title')}
              aria-pressed={settingsOpen}
              title={t('settings.openHint', { shortcut: isMac ? '⌘,' : 'Ctrl+,' })}
            >
              <SettingsIcon />
            </IconButton>
          </>
        )}
      </div>
    </header>
  )
}
