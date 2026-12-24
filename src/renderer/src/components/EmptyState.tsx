import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { RecentEntry } from '../../../preload'
import type { Cover } from '../../../shared/cover'
import mark from '../../../../build/icon.icon/Assets/artwork.png'
import './EmptyState.css'
import FileCover from './FileCover'
import { Button, CloseIcon, IconButton, Kbd, PinIcon } from './ui'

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

/** Where the reader was last: "12 / 210쪽" in a PDF, a percentage in text. */
function place({ path, place }: RecentEntry, t: TFunction): string {
  if (!place) return ''
  const { at, end } = place
  if (/\.pdf$/i.test(path)) return end > 1 ? t('home.pageOf', { page: at, pages: end }) : ''
  const percent = Math.min(100, Math.round((at / end) * 100))
  return percent ? t('home.percentRead', { percent }) : ''
}

/** `invert`: the reader looks at PDFs with dark pages in the dark theme. */
export default function EmptyState({ invert }: { invert: boolean }): JSX.Element {
  const { t, i18n } = useTranslation()
  const [recent, setRecent] = useState<RecentEntry[]>([])
  // Undefined until they are read: the list does not wait for them.
  const [covers, setCovers] = useState<Record<string, Cover>>()
  const [now, setNow] = useState(() => Date.now())
  const listRef = useRef<HTMLDivElement>(null)
  const pinFocus = useRef<{ path: string; pinned: boolean } | null>(null)

  useEffect(() => {
    const load = (): void => void window.marky.listRecent().then(setRecent)
    load()
    // Reading on in another tab or window changes how far each file is read.
    window.addEventListener('focus', load)
    const off = window.marky.onRecentUpdated(setRecent)
    return () => {
      window.removeEventListener('focus', load)
      off()
    }
  }, [])

  useEffect(() => {
    if (!recent.length) return
    let current = true
    void window.marky.listCovers().then((next) => current && setCovers(next))
    return () => {
      current = false
    }
  }, [recent])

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
                    <div className="home-recent-head mb-2 flex min-h-6 items-center justify-between gap-4 px-2">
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
                    <ul className={`home-files ${invert ? 'home-files--invert' : ''}`}>
                      {entries.map((e) => {
                        const read = place(e, t)
                        const details = [
                          duplicated.has(e.name) && folder(e.path),
                          read,
                          relTime(e.openedAt, now, t, i18n.language)
                        ]
                          .filter(Boolean)
                          .join(' · ')
                        return (
                          <li
                            key={e.path}
                            className="home-file group"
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
                              aria-label={`${kind(e.path)} ${e.name} ${details}`}
                              className="absolute inset-0 h-full group-hover:bg-hover/80"
                            />
                            <div className="home-file-body">
                              <FileCover
                                kind={kind(e.path)}
                                cover={covers && (covers[e.path] ?? null)}
                                progress={read ? e.place!.at / e.place!.end : 0}
                              />
                              <span className="home-file-name text-ui-body text-ink">{e.name}</span>
                              <span className="home-file-details truncate text-ui-caption text-muted">
                                {details}
                              </span>
                            </div>
                            <IconButton
                              size="sm"
                              data-pin-path={e.path}
                              aria-pressed={e.pinned}
                              label={t(e.pinned ? 'home.unpinEntry' : 'home.pinEntry', {
                                name: e.name
                              })}
                              className="home-file-action home-file-pin"
                              onClick={() => {
                                pinFocus.current = { path: e.path, pinned: !e.pinned }
                                void window.marky.setRecentPinned(e.path, !e.pinned)
                              }}
                            >
                              <PinIcon />
                            </IconButton>
                            <IconButton
                              size="sm"
                              onClick={() => void window.marky.removeRecent(e.path)}
                              label={t('home.removeEntry', { name: e.name })}
                              className="home-file-action home-file-remove"
                            >
                              <CloseIcon />
                            </IconButton>
                          </li>
                        )
                      })}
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
