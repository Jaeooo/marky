import ChatTitle from './ChatTitle'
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
import type { PanelEdges } from '../../../shared/context-menu'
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
  SplitIcon,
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

  // The bar takes the color of what is below it. Over the sidebar rail, the sidebar and
  // the agent panel it is gray chrome; over the document card a band in the card's color
  // joins the two. The buttons beside the logo stay put: over the open sidebar they sit
  // on gray, and with it closed the band slides in under them. The
  // columns and the band follow the card's edges. This bar is another process and cannot
  // share the document's frames, so a slide runs here as a Web Animation started at the
  // document's own start time: both follow the same clock.
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)
  const moveEdges = useCallback((edges: PanelEdges, startedAt: number | null) => {
    slideStyle(leftRef.current, { minWidth: `${edges.left}px` }, startedAt)
    slideStyle(rightRef.current, { minWidth: `${edges.right}px` }, startedAt)
    slideStyle(
      titleRef.current,
      // Hidden too, so its buttons leave the tab order with the panel closed.
      { opacity: edges.right ? '1' : '0', visibility: edges.right ? 'visible' : 'hidden' },
      startedAt
    )
    slideStyle(
      bandRef.current,
      {
        left: `${edges.left}px`,
        right: `${edges.right}px`,
        // Square where the card reaches the window's edge, round beside the panel.
        borderTopRightRadius: edges.right ? '0.75rem' : '0px'
      },
      startedAt
    )
  }, [])
  useEffect(() => window.marky.onPanelEdges(moveEdges), [moveEdges])
  // A tab switch or the first state: the new tab's edges, at once.
  const edges = state?.edges
  useEffect(() => {
    if (edges) moveEdges(edges, null)
  }, [edges, moveEdges])

  const openMenu = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    window.marky.showTabMenu(rect.left, rect.bottom)
  }

  return (
    <header
      className="relative isolate flex h-10 select-none items-stretch bg-chrome text-ink"
      style={drag}
      data-titlebar
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).dataset.titlebar !== undefined)
          window.marky.tabCommand('maximize')
      }}
    >
      <div
        ref={bandRef}
        className="pointer-events-none absolute inset-y-0 -z-10 rounded-tl-xl bg-canvas"
        aria-hidden="true"
      />
      <div
        ref={leftRef}
        // pl-1.5: the 32px logo centers over the 44px sidebar rail below (6 + 16 = 22).
        className="flex shrink-0 items-center pl-1.5 pr-1"
        data-titlebar
      >
        <span className="flex h-8 w-8 items-center justify-center text-brand" aria-hidden="true">
          <span
            className="block h-[18px] w-[18px] bg-current"
            style={{ mask: `url(${mark}) center / contain no-repeat` }}
          />
        </span>
        {/* ml-3: the buttons start 6px into the rail's right edge (6 + 32 + 12 = 44 + 6), so
            they keep a margin inside the card's band when it slides in under them. */}
        <div className="ml-3 flex items-center gap-0.5" style={noDrag}>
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

      {/* Over the document card, up to its top-right corner. */}
      <div className="flex min-w-0 flex-1 items-stretch" data-titlebar>
        <div role="tablist" className="flex min-w-0 items-center gap-1 pl-1">
          {state?.tabs.map((tab) => {
            const active = tab.id === state.activeId
            const beside = !active && state.shownIds.includes(tab.id)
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
                onContextMenu={(e) => {
                  e.preventDefault()
                  window.marky.showTabContextMenu(tab.id)
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) window.marky.closeTab(tab.id)
                }}
                className={`group flex h-7 w-52 min-w-[5rem] shrink items-center gap-1 rounded-md pl-3 pr-1 text-ui-body ${
                  active
                    ? 'bg-hover text-ink'
                    : beside
                      ? 'bg-hover/50 text-ink'
                      : 'text-muted hover:bg-hover/60'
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
        <div className="flex shrink-0 items-center pr-1.5" style={noDrag}>
          {!home && (
            <IconButton
              label={t('quickOpen.title')}
              title={`${t('quickOpen.title')} (${formatShortcut(SHORTCUTS.quickOpen, false)})`}
              onClick={() => window.marky.tabCommand('quick-open')}
            >
              <FileSearchIcon />
            </IconButton>
          )}
          {!home && (
            <IconButton
              label={t('menu.split')}
              title={`${t('menu.split')} (${formatShortcut(SHORTCUTS.split, false)})`}
              aria-pressed={(state?.shownIds.length ?? 0) > 1}
              onClick={() => window.marky.tabCommand('split')}
            >
              <SplitIcon />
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
      </div>

      {/* The agent panel's button and the window controls, over the panel when it is open. */}
      <div ref={rightRef} className="flex shrink-0 items-stretch justify-end" data-titlebar>
        {/* The agent panel's conversation title, in the top row above the panel. Out of the
            column's sizing (zero width, it takes only the room left of the window controls
            and clips there), and it fades with the panel's slide. */}
        <div
          ref={titleRef}
          className="invisible flex w-0 flex-1 items-center overflow-hidden pl-1 pr-1 opacity-0"
          data-titlebar
        >
          <ChatTitle title={state?.chatTitle ?? ''} style={noDrag} />
        </div>
        {/* In the panel's row when it is open; the same spot either way, so one place opens
            and closes it. */}
        {!home && (
          <div className="flex shrink-0 items-center pr-1" style={noDrag}>
            <IconButton
              label={t('menu.toggleAgent')}
              title={`${t('menu.toggleAgent')} (${formatShortcut(SHORTCUTS.agent, false)})`}
              onClick={() => window.marky.tabCommand('agent')}
            >
              <SidebarIcon className="-scale-x-100" />
            </IconButton>
          </div>
        )}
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

const slideTargets = new WeakMap<HTMLElement, string>()

/** Set an element's styles, sliding to them from startedAt (epoch ms) when given. */
function slideStyle(
  el: HTMLElement | null,
  to: Record<string, string>,
  startedAt: number | null
): void {
  if (!el) return
  const key = JSON.stringify(to)
  if (slideTargets.get(el) === key) {
    // The document's second report: the frame its slide really began on.
    if (startedAt !== null)
      for (const animation of el.getAnimations())
        animation.startTime = startedAt - performance.timeOrigin
    return
  }
  const live = getComputedStyle(el)
  const from = Object.fromEntries(
    Object.keys(to).map((name) => [name, live.getPropertyValue(kebab(name))])
  )
  for (const animation of el.getAnimations()) animation.cancel()
  slideTargets.set(el, key)
  Object.assign(el.style, to)
  if (startedAt === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const root = getComputedStyle(document.documentElement)
  const animation = el.animate([from, to], {
    duration: parseFloat(root.getPropertyValue('--duration-slide')),
    easing: root.getPropertyValue('--ease-ui').trim() || 'ease',
    // The document's start time can be ahead of this bar's frame clock; without a
    // backwards fill the tabs would show their end position for that frame and flicker.
    fill: 'backwards'
  })
  animation.startTime = startedAt - performance.timeOrigin
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
