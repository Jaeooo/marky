import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { RecentEntry } from '../../../preload'
import mark from '../../../../build/icon.icon/Assets/artwork.png'
import './EmptyState.css'
import { Badge, Button, CloseIcon, IconButton, Kbd, PinIcon } from './ui'

const openHint = navigator.platform.toLowerCase().includes('mac') ? '⌘O' : 'Ctrl+O'

/** Share the app icon's artwork and vertical alignment; the mask follows the theme. */
function Mark(): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="block h-28 w-28 bg-current"
      style={{
        mask: `url(${mark}) center / contain no-repeat`,
        // Icon Composer moves the 1024px artwork up by 28px.
        transform: 'translateY(-2.734375%)'
      }}
    />
  )
}

function relTime(ts: number, now: number, t: TFunction, locale: string): string {
  const m = Math.floor((now - ts) / 60000)
  if (m < 1) return t('home.justNow')
  if (m < 60) return t('home.minutesAgo', { count: m })
  const h = Math.floor(m / 60)
  if (h < 24) return t('home.hoursAgo', { count: h })
  const d = Math.floor(h / 24)
  if (d < 7) return t('home.daysAgo', { count: d })
  return new Date(ts).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
}

function kind(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  if (['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx'].includes(ext)) return 'MD'
  if (ext === 'htm') return 'HTML'
  return ext.slice(0, 5).toUpperCase() || 'FILE'
}

/** Parent folder name, shown only to tell same-named files apart. */
function folder(path: string): string {
  const parts = path.split(/[/\\]/)
  return parts[parts.length - 2] ?? ''
}

export default function EmptyState(): JSX.Element {
  const { t, i18n } = useTranslation()
  const [recent, setRecent] = useState<RecentEntry[]>([])
  const [now, setNow] = useState(() => Date.now())
  const listRef = useRef<HTMLDivElement>(null)
  const pinFocus = useRef<{ path: string; pinned: boolean } | null>(null)

  useEffect(() => {
    void window.marky.listRecent().then(setRecent)
    return window.marky.onRecentUpdated(setRecent)
  }, [])

  // A row moves between groups when pinned; keep its action focused after that move.
  useLayoutEffect(() => {
    const target = pinFocus.current
    if (!target) return
    const entry = recent.find((entry) => entry.path === target.path)
    if (entry && entry.pinned !== target.pinned) return
    pinFocus.current = null
    const button = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[data-pin-path]') ?? []
    ).find((button) => button.dataset.pinPath === target.path)
    button?.focus()
  }, [recent])

  // Keep "3 minutes ago" honest while the home screen sits open.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  const duplicated = useMemo(() => {
    const seen = new Set<string>()
    const dupes = new Set<string>()
    for (const e of recent) {
      if (seen.has(e.name)) dupes.add(e.name)
      seen.add(e.name)
    }
    return dupes
  }, [recent])

  const groups = [
    { id: 'pinned-files-title', label: t('home.pinnedFiles'), pinned: true },
    { id: 'recent-files-title', label: t('home.recent'), pinned: false }
  ]

  return (
    <div className="home-screen">
      <div className="home-layout">
        <div className="home-intro flex flex-col items-center text-center">
          <div className="text-brand">
            <Mark />
          </div>
          <h1 className="brand-wordmark -mt-2 text-ink">{t('home.wordmark')}</h1>

          <Button
            variant="primary"
            size="lg"
            onClick={() => void window.marky.openDialog()}
            className="mt-5 gap-5"
          >
            {t('home.openFile')}
            <Kbd onAccent>{openHint}</Kbd>
          </Button>
          {recent.length === 0 && (
            <p className="mt-3 text-ui-caption text-muted">{t('home.dropHint')}</p>
          )}
        </div>

        {recent.length > 0 && (
          <div className="home-recent">
            <div ref={listRef} className="home-recent-list flex flex-col gap-6">
              {groups.map((group) => {
                const entries = recent.filter((entry) => entry.pinned === group.pinned)
                if (entries.length === 0) return null
                return (
                  <section key={group.id} aria-labelledby={group.id}>
                    <div className="home-recent-head mb-2 flex min-h-6 items-center justify-between gap-4 pl-3 pr-10">
                      <h2 id={group.id} className="text-ui-caption font-medium text-muted">
                        {group.label}
                      </h2>
                      {!group.pinned && (
                        <Button
                          size="none"
                          onClick={() => void window.marky.clearRecent()}
                          className="py-1 text-ui-caption"
                        >
                          {t('home.clearAll')}
                        </Button>
                      )}
                    </div>
                    <ul className="flex flex-col gap-1">
                      {entries.map((e) => (
                        <li
                          key={e.path}
                          className="group relative shrink-0"
                          onContextMenu={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            window.marky.showContextMenu({ type: 'recent', path: e.path })
                          }}
                        >
                          <Button
                            variant="row"
                            size="none"
                            onClick={() => void window.marky.openRecent(e.path)}
                            title={e.path}
                            aria-label={`${kind(e.path)} ${e.name} ${relTime(e.openedAt, now, t, i18n.language)}`}
                            className="absolute inset-0 h-full group-hover:bg-hover/80"
                          />
                          <div className="pointer-events-none relative flex min-h-10 items-center gap-3 px-3 py-2 pr-10">
                            <Badge>{kind(e.path)}</Badge>
                            <span className="min-w-0 flex-1">
                              <span className="flex min-w-0 items-center gap-1 text-ui-body text-ink">
                                <span className="truncate">{e.name}</span>
                                <IconButton
                                  size="sm"
                                  data-pin-path={e.path}
                                  aria-pressed={e.pinned}
                                  label={t(e.pinned ? 'home.unpinEntry' : 'home.pinEntry', {
                                    name: e.name
                                  })}
                                  className={
                                    e.pinned
                                      ? 'pointer-events-auto aria-pressed:bg-transparent aria-pressed:text-muted'
                                      : 'pointer-events-none opacity-0 group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100'
                                  }
                                  onClick={() => {
                                    pinFocus.current = { path: e.path, pinned: !e.pinned }
                                    void window.marky.setRecentPinned(e.path, !e.pinned)
                                  }}
                                >
                                  <PinIcon />
                                </IconButton>
                              </span>
                              {duplicated.has(e.name) && (
                                <span className="block truncate text-ui-caption text-muted">
                                  {folder(e.path)}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-ui-caption text-muted">
                              {relTime(e.openedAt, now, t, i18n.language)}
                            </span>
                          </div>
                          <IconButton
                            size="sm"
                            onClick={() => void window.marky.removeRecent(e.path)}
                            label={t('home.removeEntry', { name: e.name })}
                            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
                          >
                            <CloseIcon />
                          </IconButton>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
