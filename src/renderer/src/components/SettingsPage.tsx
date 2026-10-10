import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  MAX_OPACITY,
  CLEAR_APPEARANCES,
  LINE_SPACINGS,
  MIN_OPACITY,
  OPACITY_STEP,
  READING_WIDTHS,
  THEME_MODES,
  type AppSettings,
  type ClearAppearance,
  type LineSpacing,
  type ReadingWidth,
  type ThemeMode
} from '../../../shared/settings'
import { DOCUMENT_ZOOM_STEPS } from '../../../shared/zoom'
import {
  Button,
  ChevronLeftIcon,
  RadioCard,
  Select,
  SettingsRow,
  SettingsSection,
  Slider,
  Switch
} from './ui'

interface Props {
  settings: AppSettings
  sidebarOpen: boolean
  onChange: (patch: Partial<AppSettings>) => Promise<void>
  onSidebarChange: (open: boolean) => void
  onClose: () => void
}

function ThemePreview({ mode }: { mode: ThemeMode }): JSX.Element {
  const appearances = mode === 'system' ? (['light', 'dark'] as const) : [mode]
  return (
    <span aria-hidden="true" className="relative mb-2 block h-14 overflow-hidden rounded-md">
      {appearances.map((appearance) => {
        const dark = appearance === 'dark'
        const glass = appearance === 'clear'
        return (
          <span
            key={appearance}
            className={`absolute inset-0 ${dark ? 'bg-[#292a2e]' : 'bg-[#e7e8eb]'}`}
            style={
              mode === 'system'
                ? { clipPath: dark ? 'inset(0 0 0 50%)' : 'inset(0 50% 0 0)' }
                : undefined
            }
          >
            {glass && (
              <span className="absolute inset-0 bg-[linear-gradient(135deg,#b4c5d3_0%,#d2c9c3_50%,#c5b5ca_100%)]" />
            )}
            <span
              className={`absolute inset-[5px] overflow-hidden rounded border shadow-sm ${glass ? 'border-white/60 bg-white/35 backdrop-blur-sm' : dark ? 'border-white/10 bg-[#37383d]' : 'border-black/5 bg-[#fafafa]'}`}
            >
              <span
                className={`flex h-3 items-center gap-0.5 border-b px-1.5 ${dark ? 'border-white/5' : 'border-black/5'}`}
              >
                {[0, 1, 2].map((dot) => (
                  <span
                    key={dot}
                    className={`h-1 w-1 rounded-full ${dark ? 'bg-white/25' : 'bg-zinc-600/25'}`}
                  />
                ))}
              </span>
              <span
                className={`absolute bottom-0 left-0 top-3 w-1/5 border-r ${dark ? 'border-white/5 bg-black/10' : 'border-black/5 bg-zinc-500/5'}`}
              />
              <span className="absolute bottom-0 left-[20%] right-0 top-3 flex flex-col gap-1 p-2">
                <span
                  className={`h-1 w-3/4 shrink-0 rounded-full ${dark ? 'bg-white/35' : 'bg-zinc-700/35'}`}
                />
                <span
                  className={`h-0.5 w-full shrink-0 rounded-full ${dark ? 'bg-white/20' : 'bg-zinc-700/20'}`}
                />
                <span
                  className={`h-0.5 w-2/3 shrink-0 rounded-full ${dark ? 'bg-white/20' : 'bg-zinc-700/20'}`}
                />
              </span>
            </span>
          </span>
        )
      })}
    </span>
  )
}

export default function SettingsPage({
  settings,
  sidebarOpen,
  onChange,
  onSidebarChange,
  onClose
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [error, setError] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const update = (patch: Partial<AppSettings>): void => {
    setError(false)
    void onChange(patch).catch(() => setError(true))
  }
  const clear = settings.theme === 'clear'

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-8 sm:px-10 sm:py-12">
        <Button onClick={onClose} size="none" className="mb-6 text-ui-caption">
          <ChevronLeftIcon />
          {t('settings.back')}
        </Button>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mb-9 text-ui-title font-semibold tracking-tight outline-none"
        >
          {t('settings.title')}
        </h1>

        <SettingsSection title={t('settings.appearance')}>
          <fieldset>
            <legend className="mb-3 text-ui-body font-medium">{t('settings.theme')}</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {THEME_MODES.map((mode) => (
                <RadioCard
                  key={mode}
                  name="theme"
                  value={mode}
                  checked={settings.theme === mode}
                  onChange={() => update({ theme: mode })}
                  label={t(`settings.themes.${mode}`)}
                  preview={<ThemePreview mode={mode} />}
                />
              ))}
            </div>
          </fieldset>

          {clear && (
            <div className="mt-6">
              <SettingsRow label={t('settings.clearAppearance')} controlId="clear-appearance">
                <Select
                  id="clear-appearance"
                  className="w-28"
                  value={settings.clearAppearance}
                  onChange={(e) => update({ clearAppearance: e.target.value as ClearAppearance })}
                >
                  {CLEAR_APPEARANCES.map((appearance) => (
                    <option key={appearance} value={appearance}>
                      {t(`settings.themes.${appearance}`)}
                    </option>
                  ))}
                </Select>
              </SettingsRow>
            </div>
          )}

          <div className={`mt-6 ${clear ? '' : 'opacity-50'}`}>
            <div className="mb-2 flex items-center justify-between gap-4">
              <label htmlFor="window-opacity" className="text-ui-body font-medium">
                {t('settings.opacity')}
              </label>
              <output htmlFor="window-opacity" className="text-ui-caption tabular-nums text-muted">
                {Math.round(settings.opacity * 100)}%
              </output>
            </div>
            <Slider
              id="window-opacity"
              min={MIN_OPACITY * 100}
              max={MAX_OPACITY * 100}
              step={OPACITY_STEP * 100}
              value={Math.round(settings.opacity * 100)}
              disabled={!clear}
              aria-describedby="opacity-hint"
              onChange={(e) => update({ opacity: Number(e.target.value) / 100 })}
            />
            <p id="opacity-hint" className="mt-1 text-ui-caption text-muted">
              {t('settings.opacityHint')}
            </p>
          </div>
        </SettingsSection>

        <SettingsSection title={t('settings.reading')} divided>
          <SettingsRow
            label={t('settings.readingWidth')}
            description={t('settings.readingLayoutHint')}
            controlId="reading-width"
          >
            <Select
              id="reading-width"
              className="w-28"
              value={settings.readingWidth}
              aria-describedby="reading-width-hint"
              onChange={(e) => update({ readingWidth: e.target.value as ReadingWidth })}
            >
              {READING_WIDTHS.map((width) => (
                <option key={width} value={width}>
                  {t(`settings.readingWidths.${width}`)}
                </option>
              ))}
            </Select>
          </SettingsRow>

          <div className="mt-6">
            <SettingsRow label={t('settings.lineSpacing')} controlId="line-spacing">
              <Select
                id="line-spacing"
                className="w-28"
                value={settings.lineSpacing}
                onChange={(e) => update({ lineSpacing: e.target.value as LineSpacing })}
              >
                {LINE_SPACINGS.map((spacing) => (
                  <option key={spacing} value={spacing}>
                    {t(`settings.lineSpacings.${spacing}`)}
                  </option>
                ))}
              </Select>
            </SettingsRow>
          </div>

          <div className="mt-6">
            <SettingsRow
              label={t('settings.defaultZoom')}
              description={t('settings.zoomHint')}
              controlId="default-zoom"
            >
              <Select
                id="default-zoom"
                className="w-28"
                value={settings.defaultZoom}
                aria-describedby="default-zoom-hint"
                onChange={(e) => update({ defaultZoom: Number(e.target.value) })}
              >
                {DOCUMENT_ZOOM_STEPS.map((zoom) => (
                  <option key={zoom} value={zoom}>
                    {Math.round(zoom * 100)}%
                  </option>
                ))}
              </Select>
            </SettingsRow>
          </div>

          <div className="mt-6">
            <SettingsRow
              label={t('settings.sidebar')}
              description={t('settings.sidebarHint')}
              controlId="sidebar-visible"
            >
              <Switch
                id="sidebar-visible"
                checked={sidebarOpen}
                onCheckedChange={onSidebarChange}
                aria-labelledby="sidebar-visible-label"
                aria-describedby="sidebar-visible-hint"
              />
            </SettingsRow>
          </div>
        </SettingsSection>

        {error && (
          <p role="alert" className="mt-9 text-ui-caption text-danger">
            {t('settings.saveFailed')}
          </p>
        )}
      </div>
    </main>
  )
}
