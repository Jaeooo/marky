import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppSettings } from '../../../shared/settings'
import { Button, ChevronLeftIcon } from './ui'
import AppearanceSettings from './settings/AppearanceSettings'
import ReadingSettings from './settings/ReadingSettings'
import GeneralSettings from './settings/GeneralSettings'

interface Props {
  settings: AppSettings
  sidebarOpen: boolean
  onChange: (patch: Partial<AppSettings>) => Promise<void>
  onReset: () => Promise<void>
  onSidebarChange: (open: boolean) => void
  onClose: () => void
}

export default function SettingsPage({
  settings,
  sidebarOpen,
  onChange,
  onReset,
  onSidebarChange,
  onClose
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [page, setPage] = useState<'general' | 'appearance' | 'reading'>('general')
  const [error, setError] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
    headingRef.current?.focus({ preventScroll: true })
  }, [page])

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
      <div className="mx-auto max-w-4xl px-6 py-8 sm:px-10 sm:py-12">
        <Button onClick={onClose} size="none" className="mb-6 text-ui-caption">
          <ChevronLeftIcon />
          {t('settings.back')}
        </Button>
        <div className="grid gap-8 md:grid-cols-[9rem_minmax(0,1fr)]">
          <nav
            aria-label={t('settings.navigation')}
            className="flex flex-wrap gap-1 self-start md:sticky md:top-8 md:flex-col"
          >
            {(['general', 'appearance', 'reading'] as const).map((category) => (
              <Button
                key={category}
                aria-current={page === category ? 'page' : undefined}
                aria-controls="settings-content"
                onClick={() => setPage(category)}
                className="justify-start"
              >
                {t(`settings.${category}`)}
              </Button>
            ))}
          </nav>

          <section id="settings-content" aria-labelledby="settings-page-title" className="min-w-0">
            <h1
              id="settings-page-title"
              ref={headingRef}
              tabIndex={-1}
              className="mb-8 text-ui-title font-semibold tracking-tight outline-none"
            >
              {t(`settings.${page}`)}
            </h1>

            {page === 'general' ? (
              <GeneralSettings settings={settings} onChange={update} onReset={reset} />
            ) : page === 'appearance' ? (
              <AppearanceSettings settings={settings} onChange={update} />
            ) : (
              <ReadingSettings
                settings={settings}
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
