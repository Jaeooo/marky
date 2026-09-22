import { useTranslation } from 'react-i18next'

interface Props {
  title: string
  dark: boolean
  isMac: boolean
  onToggleTheme: () => void
  showSidebarToggle: boolean
  reserveLeftInset: boolean
  onToggleSidebar: () => void
}

export function SidebarIcon({ active }: { active: boolean }): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <rect
        x="1.5"
        y="2.5"
        width="5"
        height="11"
        rx="1.5"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  )
}

/**
 * Thin draggable strip: sidebar toggle (only when the sidebar isn't already
 * on screen owning that corner — see Sidebar.tsx), current file name, plus a
 * light/dark toggle. File opening lives in the native menu (File → Open).
 */
export default function Toolbar({
  title,
  dark,
  isMac,
  onToggleTheme,
  showSidebarToggle,
  reserveLeftInset,
  onToggleSidebar
}: Props): JSX.Element {
  const { t } = useTranslation()

  return (
    <header
      className="flex h-10 shrink-0 items-center border-b border-zinc-200 px-2 dark:border-zinc-800"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* When the sidebar isn't showing, this strip owns the corner and
          needs to clear the macOS traffic lights. */}
      <div
        className={`flex shrink-0 items-center ${reserveLeftInset ? (isMac ? 'pl-16' : 'pl-1') : ''}`}
      >
        {showSidebarToggle && (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={t('viewer.openSidebar')}
            title={t('viewer.openSidebarHint', { shortcut: '⌘B' })}
            className="rounded p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <SidebarIcon active={false} />
          </button>
        )}
      </div>

      <div className="flex-1 truncate text-center text-xs text-zinc-400 dark:text-zinc-500">
        {title}
      </div>

      <div
        className="w-16 shrink-0 text-right"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={dark ? t('viewer.lightMode') : t('viewer.darkMode')}
          title={
            dark
              ? t('viewer.lightModeHint', { shortcut: '⌘⇧L' })
              : t('viewer.darkModeHint', { shortcut: '⌘⇧L' })
          }
          className="rounded p-1.5 text-sm text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          {dark ? '☀' : '☾'}
        </button>
      </div>
    </header>
  )
}
