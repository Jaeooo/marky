import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent
} from 'react'
import { useTranslation } from 'react-i18next'
import type { TabsState } from '../../../preload'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import { applyRootTheme } from '../theme'
import mark from '../../../../build/icon.icon/Assets/artwork.png'
import {
  ChevronLeftIcon,
  CloseIcon,
  FileSearchIcon,
  FolderIcon,
  IconButton,
  MoonIcon,
  WindowControls,
  PlusIcon,
  SettingsIcon,
  SidebarIcon,
  SunIcon
} from './ui'

const drag = { WebkitAppRegion: 'drag' } as CSSProperties
const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path

/**
 * Windows title bar: app menu, navigation for the active tab, the tabs, and
 * window controls. The tabs' documents are separate renderers main stacks
 * below this strip.
 */
export default function TabBar(): JSX.Element {
  const { t } = useTranslation()
  const [state, setState] = useState<TabsState | null>(null)
  const [dark, setDark] = useState(false)
  // The home screen has no outline or document search, so their buttons step aside.
  const home = Boolean(state && !state.tabs.find((tab) => tab.id === state.activeId)?.path)
  const history = Boolean(state?.navigation.canGoBack || state?.navigation.canGoForward)

  useEffect(() => {
    void window.marky.getTheme().then((theme) => {
      void applyRootTheme(theme)
      setDark(theme.dark)
    })
    const offTheme = window.marky.onThemeUpdated((theme) => {
      setDark(theme.dark)
      // Main uncovers the window once this bar and the document below have drawn it.
      void applyRootTheme(theme).then(() => window.marky.themePainted())
    })
    const offTabs = window.marky.onTabsUpdated(setState)
    window.marky.tabsReady()
    // A link or file dropped on the bar would otherwise navigate the bar itself away.
    const block = (e: DragEvent): void => e.preventDefault()
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      offTheme()
      offTabs()
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  // Tabs start where the document does, past its sidebar. This bar is another process
  // and cannot share the document's frames, so a slide runs here as a Web Animation
  // started at the document's own start time: both follow the same clock.
  const columnRef = useRef<HTMLDivElement>(null)
  const edgeRef = useRef<number | null>(null)
  const moveEdge = useCallback((edge: number, startedAt: number | null) => {
    const column = columnRef.current
    if (!column) return
    if (edge === edgeRef.current) {
      // The document's second report: the frame its slide really began on.
      if (startedAt !== null)
        for (const animation of column.getAnimations())
          animation.startTime = startedAt - performance.timeOrigin
      return
    }
    const from = getComputedStyle(column).minWidth
    for (const animation of column.getAnimations()) animation.cancel()
    edgeRef.current = edge
    column.style.minWidth = `${edge}px`
    if (startedAt === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const root = getComputedStyle(document.documentElement)
    const animation = column.animate([{ minWidth: from }, { minWidth: `${edge}px` }], {
      duration: parseFloat(root.getPropertyValue('--duration-slide')),
      easing: root.getPropertyValue('--ease-ui').trim() || 'ease',
      // The document's start time can be ahead of this bar's frame clock; without a
      // backwards fill the tabs would show their end position for that frame and flicker.
      fill: 'backwards'
    })
    animation.startTime = startedAt - performance.timeOrigin
  }, [])
  useEffect(() => window.marky.onSidebarEdge(moveEdge), [moveEdge])
  // A tab switch or the first state: the new tab's edge, at once.
  const edge = state?.sidebarEdge
  useEffect(() => {
    if (edge !== undefined) moveEdge(edge, null)
  }, [edge, moveEdge])

  const openMenu = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    window.marky.showTabMenu(rect.left, rect.bottom)
  }

  return (
    <header
      className="flex h-10 select-none items-stretch bg-chrome text-ink"
      style={drag}
      data-titlebar
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).dataset.titlebar !== undefined)
          window.marky.tabCommand('maximize')
      }}
    >
      <div
        ref={columnRef}
        // pl-1.5: the 32px logo centers over the 44px sidebar rail below (6 + 16 = 22).
        className="flex shrink-0 items-center pl-1.5 pr-1"
        data-titlebar
      >
        <div className="flex items-center gap-0.5" style={noDrag}>
          <span className="flex h-8 w-8 items-center justify-center text-brand" aria-hidden="true">
            <span
              className="block h-[18px] w-[18px] bg-current"
              style={{ mask: `url(${mark}) center / contain no-repeat` }}
            />
          </span>
          <IconButton label={t('tabs.menu')} title={t('tabs.menu')} onClick={openMenu}>
            <MoreIcon />
          </IconButton>
          {!home && (
            <IconButton
              label={t('menu.toggleSidebar')}
              title={`${t('menu.toggleSidebar')} (${formatShortcut(SHORTCUTS.sidebar, false)})`}
              onClick={() => window.marky.tabCommand('sidebar')}
            >
              <SidebarIcon />
            </IconButton>
          )}
          <IconButton
            label={t('menu.openFolder')}
            title={t('menu.openFolder')}
            onClick={() => window.marky.tabCommand('open-folder')}
          >
            <FolderIcon />
          </IconButton>
          {(!home || history) && (
            <>
              <IconButton
                label={t('navigation.back')}
                title={`${t('navigation.back')} (${formatShortcut(SHORTCUTS.back, false)})`}
                disabled={!state?.navigation.canGoBack}
                onClick={() => window.marky.tabCommand('back')}
              >
                <ChevronLeftIcon />
              </IconButton>
              <IconButton
                label={t('navigation.forward')}
                title={`${t('navigation.forward')} (${formatShortcut(SHORTCUTS.forward, false)})`}
                disabled={!state?.navigation.canGoForward}
                onClick={() => window.marky.tabCommand('forward')}
              >
                <ChevronLeftIcon className="rotate-180" />
              </IconButton>
            </>
          )}
        </div>
      </div>

      {/* Plain gray chrome; the tabs inside start over the document (see moveEdge). */}
      <div className="flex min-w-0 flex-1 items-stretch" data-titlebar>
        <div role="tablist" className="flex min-w-0 items-center gap-1 pl-1">
          {state?.tabs.map((tab) => {
            const active = tab.id === state.activeId
            const title = tab.settings
              ? t('settings.title')
              : tab.path
                ? fileName(tab.path)
                : t('tabs.untitled')
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={active}
                title={tab.path ?? title}
                onMouseDown={(e) => {
                  if (e.button === 0) window.marky.activateTab(tab.id)
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) window.marky.closeTab(tab.id)
                }}
                className={`group flex h-7 w-52 min-w-[5rem] shrink items-center gap-1 rounded-md pl-3 pr-1 text-ui-body ${
                  active ? 'bg-hover text-ink' : 'text-muted hover:bg-hover/60'
                }`}
                style={noDrag}
              >
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <IconButton
                  size="sm"
                  label={t('tabs.close')}
                  title={`${t('tabs.close')} (${formatShortcut(SHORTCUTS.close, false)})`}
                  className={active ? '' : 'opacity-0 group-hover:opacity-100'}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => window.marky.closeTab(tab.id)}
                >
                  <CloseIcon />
                </IconButton>
              </div>
            )
          })}
        </div>
        <div className="flex shrink-0 items-center px-1" style={noDrag}>
          <IconButton
            label={t('tabs.newTab')}
            title={`${t('tabs.newTab')} (${formatShortcut(SHORTCUTS.newTab, false)})`}
            onClick={() => window.marky.tabCommand('new-tab')}
          >
            <PlusIcon />
          </IconButton>
        </div>

        <div className="min-w-4 flex-1" data-titlebar />
        <div className="flex shrink-0 items-center pr-2" style={noDrag}>
          {!home && (
            <IconButton
              label={t('quickOpen.title')}
              title={`${t('quickOpen.title')} (${formatShortcut(SHORTCUTS.quickOpen, false)})`}
              onClick={() => window.marky.tabCommand('quick-open')}
            >
              <FileSearchIcon />
            </IconButton>
          )}
          {/* App-wide controls live here; the document toolbar keeps only document controls. */}
          <IconButton
            label={dark ? t('viewer.lightMode') : t('viewer.darkMode')}
            title={`${t('menu.toggleTheme')} (${formatShortcut(SHORTCUTS.theme, false)})`}
            onClick={() => window.marky.tabCommand('theme')}
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </IconButton>
          <IconButton
            label={t('settings.title')}
            title={t('settings.openHint', { shortcut: 'Ctrl+,' })}
            aria-pressed={Boolean(state?.tabs.find((tab) => tab.id === state.activeId)?.settings)}
            onClick={() => window.marky.tabCommand('settings')}
          >
            <SettingsIcon />
          </IconButton>
        </div>
        <div className="flex shrink-0 items-stretch" style={noDrag}>
          <WindowControls
            maximized={Boolean(state?.maximized)}
            labels={{
              minimize: t('tabs.minimize'),
              maximize: t('tabs.maximize'),
              restore: t('tabs.restore'),
              close: t('tabs.closeWindow')
            }}
            onCommand={(command) => window.marky.tabCommand(command)}
          />
        </div>
      </div>
    </header>
  )
}

function MoreIcon(): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="13" cy="8" r="1.3" />
    </svg>
  )
}
