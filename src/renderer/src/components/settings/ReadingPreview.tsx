import { useTranslation } from 'react-i18next'
import type { AppSettings } from '../../../../shared/settings'
import { useReadingFont } from '../../reading/reading-font'

interface Props {
  settings: Pick<
    AppSettings,
    'readingWidth' | 'lineSpacing' | 'readingFont' | 'textAlignment' | 'defaultZoom'
  >
}

export default function ReadingPreview({ settings }: Props): JSX.Element {
  const { t } = useTranslation()
  const heading = t('settings.preview.heading')
  const paragraphs = [t('settings.preview.firstParagraph'), t('settings.preview.secondParagraph')]
  const font = useReadingFont(settings.readingFont, heading + paragraphs.join(''))

  return (
    <figure className="overflow-hidden rounded-card border border-control-line/40 bg-panel/40">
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
            fontFamily: font === 'serif' ? 'var(--font-serif)' : undefined,
            visibility: font ? undefined : 'hidden',
            // Normalize the real document widths to this miniature viewport.
            maxWidth: `calc(100% * var(--document-width-${settings.readingWidth}) / var(--document-width-wide) * ${settings.defaultZoom})`,
            fontSize: `calc(0.875rem * ${settings.defaultZoom})`,
            lineHeight: `var(--document-line-height-${settings.lineSpacing})`
          }}
        >
          <h2 className="mb-[0.75em] text-[1.25em] font-semibold leading-[1.3]">{heading}</h2>
          <div style={{ textAlign: settings.textAlignment }}>
            <p>{paragraphs[0]}</p>
            <p className="mt-[1em]">{paragraphs[1]}</p>
          </div>
        </div>
      </div>
    </figure>
  )
}
