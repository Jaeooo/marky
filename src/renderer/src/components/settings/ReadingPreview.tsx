import { useTranslation } from 'react-i18next'
import type { AppSettings } from '../../../../shared/settings'

interface Props {
  settings: Pick<AppSettings, 'readingWidth' | 'lineSpacing' | 'defaultZoom'>
}

export default function ReadingPreview({ settings }: Props): JSX.Element {
  const { t } = useTranslation()

  return (
    <figure className="mt-6 overflow-hidden rounded-card border border-control-line/40 bg-panel/40">
      <figcaption className="flex items-center justify-between px-5 pt-4 text-ui-caption text-muted">
        <span>{t('settings.preview.title')}</span>
        <span className="tabular-nums">{Math.round(settings.defaultZoom * 100)}%</span>
      </figcaption>
      <div
        className="h-56 overflow-hidden px-5 py-5"
        style={{ maskImage: 'linear-gradient(to bottom, #000 calc(100% - 1.5rem), transparent)' }}
      >
        <div
          className="mx-auto text-ink"
          style={{
            // Normalize the real document widths to this miniature viewport.
            maxWidth: `calc(100% * var(--document-width-${settings.readingWidth}) / var(--document-width-wide) * ${settings.defaultZoom})`,
            fontSize: `calc(0.875rem * ${settings.defaultZoom})`,
            lineHeight: `var(--document-line-height-${settings.lineSpacing})`
          }}
        >
          <h2 className="mb-[0.75em] text-[1.25em] font-semibold leading-[1.3]">
            {t('settings.preview.heading')}
          </h2>
          <p>{t('settings.preview.firstParagraph')}</p>
          <p className="mt-[1em]">{t('settings.preview.secondParagraph')}</p>
        </div>
      </div>
    </figure>
  )
}
