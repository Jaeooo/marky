import { useTranslation } from 'react-i18next'
import {
  LINE_SPACINGS,
  READING_PROGRESSES,
  READING_WIDTHS,
  type AppSettings,
  type LineSpacing,
  type ReadingProgress,
  type ReadingWidth
} from '../../../../shared/settings'
import { DOCUMENT_ZOOM_STEPS } from '../../../../shared/zoom'
import { Select, SettingsRow, Switch } from '../ui'
import ReadingPreview from './ReadingPreview'

interface Props {
  settings: AppSettings
  sidebarOpen: boolean
  onChange: (patch: Partial<AppSettings>) => void
  onSidebarChange: (open: boolean) => void
}

export default function ReadingSettings({
  settings,
  sidebarOpen,
  onChange: update,
  onSidebarChange
}: Props): JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <div className="mb-8">
        <ReadingPreview settings={settings} />
      </div>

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

      <div className="mt-8 border-t border-line pt-6">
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
        <div className="mt-6">
          <SettingsRow
            label={t('settings.readingProgress')}
            description={t('settings.readingProgressHint')}
            controlId="reading-progress"
          >
            <Select
              id="reading-progress"
              className="w-28"
              value={settings.readingProgress}
              aria-describedby="reading-progress-hint"
              onChange={(e) => update({ readingProgress: e.target.value as ReadingProgress })}
            >
              {READING_PROGRESSES.map((progress) => (
                <option key={progress} value={progress}>
                  {t(`settings.readingProgresses.${progress}`)}
                </option>
              ))}
            </Select>
          </SettingsRow>
        </div>
      </div>
    </>
  )
}
