import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  LANGUAGE_MODES,
  WINDOW_SIZES,
  type AppSettings,
  type LanguageMode,
  type WindowSize
} from '../../../../shared/settings'
import { Button, Select, SettingsRow } from '../ui'
import ShortcutGuide from './ShortcutGuide'

interface Props {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
  onReset: () => Promise<void>
}

export default function GeneralSettings({ settings, onChange, onReset }: Props): JSX.Element {
  const { t } = useTranslation()
  const [resetting, setResetting] = useState(false)
  const resetRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="space-y-6">
        <SettingsRow label={t('settings.language')} controlId="app-language">
          <Select
            id="app-language"
            className="w-28"
            value={settings.language}
            onChange={(event) => onChange({ language: event.target.value as LanguageMode })}
          >
            {LANGUAGE_MODES.map((language) => (
              <option key={language} value={language}>
                {language === 'system'
                  ? t('settings.themes.system')
                  : language === 'ko'
                    ? '한국어'
                    : 'English'}
              </option>
            ))}
          </Select>
        </SettingsRow>
        <SettingsRow
          label={t('settings.windowSize.label')}
          description={t('settings.windowSize.hint')}
          controlId="window-size"
        >
          <Select
            id="window-size"
            className="w-40"
            value={settings.windowSize}
            onChange={(event) => onChange({ windowSize: event.target.value as WindowSize })}
          >
            {WINDOW_SIZES.map((size) => (
              <option key={size} value={size}>
                {t(`settings.windowSize.${size}`)}
              </option>
            ))}
          </Select>
        </SettingsRow>
      </div>
      <ShortcutGuide />
      <div className="mt-8 border-t border-line pt-6">
        <SettingsRow
          label={t('settings.reset.label')}
          description={t('settings.reset.hint')}
          controlId="reset-settings"
        >
          <Button
            ref={resetRef}
            id="reset-settings"
            variant="secondary"
            size="sm"
            disabled={resetting}
            aria-busy={resetting}
            aria-label={t('settings.reset.action')}
            aria-describedby="reset-settings-hint"
            onClick={() => {
              setResetting(true)
              void onReset().finally(() => {
                setResetting(false)
                requestAnimationFrame(() => resetRef.current?.focus({ preventScroll: true }))
              })
            }}
          >
            {t('settings.reset.action')}
          </Button>
        </SettingsRow>
      </div>
    </>
  )
}
