import { useTranslation } from 'react-i18next'
import type { Highlight as SavedHighlight } from '../../../shared/highlight'
import { Button } from './ui'

/** The open document's highlights in reading order; one jumps to its place. */
export default function HighlightList({
  highlights,
  onSelect
}: {
  highlights: SavedHighlight[]
  onSelect: (id: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <ul className="sidebar-list">
      {highlights.map((highlight) => (
        <li key={highlight.id} className="group flex items-stretch">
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
  )
}
