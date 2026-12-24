import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppSettings } from '../../../shared/settings'
import { Button, ChevronLeftIcon, SearchIcon, TextInput } from './ui'
import AppearanceSettings from './settings/AppearanceSettings'
import ReadingSettings from './settings/ReadingSettings'
import GeneralSettings from './settings/GeneralSettings'
import ShortcutGuide, { SHORTCUT_LABELS } from './settings/ShortcutGuide'
import AISettings from './settings/AISettings'

const PAGES = ['general', 'appearance', 'reading', 'ai', 'shortcuts'] as const
type Page = (typeof PAGES)[number]
const pageTitle = (page: Page): string =>
  page === 'shortcuts' || page === 'ai' ? `settings.${page}.title` : `settings.${page}`

/** What the settings search can find: a label, its page, and the control to focus. */
const SEARCHABLE: { page: Page; label: string; id?: string }[] = [
  { page: 'general', label: 'settings.language', id: 'app-language' },
  { page: 'general', label: 'settings.windowSize.label', id: 'window-size' },
  { page: 'general', label: 'settings.reset.label', id: 'reset-settings' },
  { page: 'appearance', label: 'settings.theme' },
  ...(window.marky.tabbed
    ? []
    : [
        { page: 'appearance' as const, label: 'settings.clearAppearance', id: 'clear-appearance' },
        { page: 'appearance' as const, label: 'settings.opacity', id: 'window-opacity' }
      ]),
  { page: 'ai', label: 'settings.ai.default', id: 'ai-default' },
  { page: 'ai', label: 'settings.ai.clear', id: 'ai-clear' },
  { page: 'reading', label: 'settings.readingWidth', id: 'reading-width' },
  { page: 'reading', label: 'settings.lineSpacing', id: 'line-spacing' },
  { page: 'reading', label: 'settings.readingFont', id: 'reading-font' },
  { page: 'reading', label: 'settings.textAlignment', id: 'text-alignment' },
  { page: 'reading', label: 'settings.defaultZoom', id: 'default-zoom' },
  { page: 'reading', label: 'settings.pdfCleanCopy', id: 'pdf-clean-copy' },
  { page: 'reading', label: 'settings.paperTone', id: 'paper-tone' },
  { page: 'reading', label: 'settings.sidebar', id: 'sidebar-visible' },
  { page: 'reading', label: 'settings.readingProgress', id: 'reading-progress' },
  ...[...new Set(SHORTCUT_LABELS)].map((label) => ({ page: 'shortcuts' as const, label }))
]

interface Props {
  settings: AppSettings
  dark: boolean
  sidebarOpen: boolean
  onChange: (patch: Partial<AppSettings>) => Promise<void>
  onReset: () => Promise<void>
  onSidebarChange: (open: boolean) => void
  onClose: () => void
}

export default function SettingsPage({
  settings,
  dark,
  sidebarOpen,
  onChange,
  onReset,
  onSidebarChange,
  onClose
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [page, setPage] = useState<Page>('general')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<string>()
  const needle = query.trim().toLowerCase()
  const results = needle
    ? SEARCHABLE.filter(
        (item) =>
          t(item.label).toLowerCase().includes(needle) ||
          t(pageTitle(item.page)).toLowerCase().includes(needle)
      )
    : []
  const [error, setError] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
    headingRef.current?.focus({ preventScroll: true })
  }, [page])

  // A search hit lands on its control once the page has rendered.
  useEffect(() => {
    if (!target) return
    const el = document.getElementById(target)
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
    setTarget(undefined)
  }, [target, page])

  const go = (item: (typeof SEARCHABLE)[number]): void => {
    setPage(item.page)
    setQuery('')
    setTarget(item.id)
  }

  const update = (patch: Partial<AppSettings>): void => {
    setError(false)
    void onChange(patch).catch(() => setError(true))
  }

  const reset = async (): Promise<void> => {
    setError(false)
    try {
      await onReset()
    } catch {
      setError(true)
    }
  }

  return (
    <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 py-8 sm:px-10 sm:py-12">
        <Button onClick={onClose} size="none" className="mb-6 text-ui-caption">
          <ChevronLeftIcon />
          {t('settings.back')}
        </Button>
        <div className="grid gap-10 md:grid-cols-[14rem_minmax(0,1fr)]">
          <nav
            aria-label={t('settings.navigation')}
            className="flex flex-wrap gap-1 self-start md:sticky md:top-8 md:flex-col"
          >
            <div className="relative mb-2 w-full">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <TextInput
                type="search"
                value={query}
                placeholder={t('settings.search')}
                aria-label={t('settings.search')}
                className="w-full border-control-line/80 bg-transparent pl-8"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) go(results[0])
                  if (e.key === 'Escape' && query) {
                    e.preventDefault()
                    setQuery('')
                  }
                }}
              />
            </div>
            {needle ? (
              results.length ? (
                results.map((item) => (
                  <Button
                    key={item.page + item.label}
                    onClick={() => go(item)}
                    className="flex-col items-start gap-0 text-left"
                  >
                    {t(item.label)}
                    <span className="text-ui-caption text-muted">{t(pageTitle(item.page))}</span>
                  </Button>
                ))
              ) : (
                <p className="px-3 py-2 text-ui-caption text-muted">{t('settings.noResults')}</p>
              )
            ) : (
              PAGES.map((category) => (
                <Button
                  key={category}
                  aria-current={page === category ? 'page' : undefined}
                  aria-controls="settings-content"
                  onClick={() => setPage(category)}
                  className="justify-start"
                >
                  {t(pageTitle(category))}
                </Button>
              ))
            )}
          </nav>

          <section id="settings-content" aria-labelledby="settings-page-title" className="min-w-0">
            <h1
              id="settings-page-title"
              ref={headingRef}
              tabIndex={-1}
              className="mb-8 text-ui-title font-semibold tracking-tight outline-none"
            >
              {t(pageTitle(page))}
            </h1>

            {page === 'general' ? (
              <GeneralSettings settings={settings} onChange={update} onReset={reset} />
            ) : page === 'shortcuts' ? (
              <ShortcutGuide />
            ) : page === 'ai' ? (
              <AISettings />
            ) : page === 'appearance' ? (
              <AppearanceSettings settings={settings} onChange={update} />
            ) : (
              <ReadingSettings
                settings={settings}
                dark={dark}
                sidebarOpen={sidebarOpen}
                onChange={update}
                onSidebarChange={onSidebarChange}
              />
            )}

            {error && (
              <p role="alert" className="mt-9 text-ui-caption text-danger">
                {t('settings.saveFailed')}
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  )
}
