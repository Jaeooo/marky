import { useTranslation } from 'react-i18next'
import { LANGUAGE_MODES, type AppSettings, type LanguageMode } from '../../../../shared/settings'
import { Select, SettingsRow } from '../ui'
import ShortcutGuide from './ShortcutGuide'

interface Props {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}

export default function GeneralSettings({ settings, onChange }: Props): JSX.Element {
  const { t } = useTranslation()
  return (
    <>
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
      <ShortcutGuide />
    </>
  )
}
