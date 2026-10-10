import { useEffect, useMemo, useState } from 'react'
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
      className="block h-20 w-20 bg-current"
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
  if (ext === 'pdf') return 'PDF'
  if (ext === 'html' || ext === 'htm') return 'HTML'
  return 'MD'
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

  useEffect(() => {
    void window.marky.listRecent().then(setRecent)
    return window.marky.onRecentUpdated(setRecent)
  }, [])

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

  return (
    <div className="home-screen">
      <div className={`home-layout ${recent.length > 0 ? 'home-layout--with-recent' : ''}`}>
        <div className="home-intro flex flex-col items-center text-center">
          <div className="text-brand">
            <Mark />
          </div>
          <h1 className="text-ui-title font-semibold tracking-[-0.04em] text-ink">Marky</h1>

          <Button
            variant="primary"
            size="lg"
            onClick={() => void window.marky.openDialog()}
            className="mt-5 gap-5"
          >
            {t('home.openFile')}
            <Kbd onAccent>{openHint}</Kbd>
          </Button>
        </div>

        {recent.length > 0 && (
          <section className="home-recent" aria-labelledby="recent-files-title">
            <div className="home-recent-heading mb-3 flex shrink-0 items-center justify-between py-1 pl-3 pr-9">
              <h2 id="recent-files-title" className="text-ui-caption font-medium text-muted">
                {t('home.recent')}
              </h2>
              <Button
                size="none"
                disabled={!recent.some((entry) => !entry.pinned)}
                onClick={() => void window.marky.clearRecent()}
                className="px-1 py-1 text-ui-caption"
              >
                {t('home.clearAll')}
              </Button>
            </div>
            <ul className="home-recent-list flex flex-col gap-1">
              {recent.map((e) => (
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
                    className="gap-3 pr-10"
                  >
                    <Badge>{kind(e.path)}</Badge>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                        <span className="truncate">{e.name}</span>
                        {e.pinned && (
                          <span
                            role="img"
                            aria-label={t('home.pinned')}
                            title={t('home.pinned')}
                            className="shrink-0 text-muted"
                          >
                            <PinIcon />
                          </span>
                        )}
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
                  </Button>
                  <IconButton
                    size="sm"
                    onClick={() => void window.marky.removeRecent(e.path)}
                    label={t('home.removeEntry', { name: e.name })}
                    className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                  >
                    <CloseIcon />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
