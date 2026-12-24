import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  colorOf,
  HIGHLIGHT_COLORS,
  type Highlight as SavedHighlight,
  type HighlightColor
} from '../../../shared/highlight'
import { Button, IconButton } from './ui'

const fill = (color: HighlightColor): React.CSSProperties => ({
  backgroundColor: `rgb(var(--highlight-${color}))`
})

/** The open document's highlights in reading order; one jumps to its place. */
export default function HighlightList({
  highlights,
  onSelect
}: {
  highlights: SavedHighlight[]
  onSelect: (id: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [only, setOnly] = useState<HighlightColor | null>(null)
  const used = HIGHLIGHT_COLORS.filter((color) => highlights.some((h) => colorOf(h) === color))
  // Its last highlight is gone, or there is no filter left to turn off.
  if (only && (used.length < 2 || !used.includes(only))) setOnly(null)
  return (
    <>
      {used.length > 1 && (
        <div role="group" aria-label={t('viewer.highlightFilter')} className="sidebar-toolbar">
          {used.map((color) => (
            <IconButton
              key={color}
              size="sm"
              label={t(`viewer.highlightColors.${color}`)}
              title={t(`viewer.highlightColors.${color}`)}
              aria-pressed={color === only}
              onClick={() => setOnly(color === only ? null : color)}
            >
              <span
                className={`highlight-dot ${only && color !== only ? 'opacity-40' : ''}`}
                style={fill(color)}
              />
            </IconButton>
          ))}
        </div>
      )}
      <ul className="sidebar-list">
        {highlights
          .filter((highlight) => !only || colorOf(highlight) === only)
          .map((highlight) => (
            <li key={highlight.id} className="group flex items-stretch">
              <span
                role="img"
                aria-label={t(`viewer.highlightColors.${colorOf(highlight)}`)}
                className="highlight-bar"
                style={fill(colorOf(highlight))}
              />
              <Button
                size="none"
                onClick={() => onSelect(highlight.id)}
                className="sidebar-row min-w-0 flex-1"
              >
                <span className="line-clamp-3 whitespace-normal break-words">
                  {highlight.text.replace(/\s+/g, ' ')}
                </span>
                {highlight.page && (
                  <span className="block text-ui-caption text-muted">
                    p. {highlight.pageLabel ?? highlight.page}
                  </span>
                )}
              </Button>
              <Button
                size="none"
                onClick={() => void window.marky.removeHighlight(highlight.id)}
                aria-label={t('context.removeHighlight')}
                title={t('context.removeHighlight')}
                className="rounded-none px-2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
              >
                ×
              </Button>
            </li>
          ))}
      </ul>
    </>
  )
}
