import { useTranslation } from 'react-i18next'
import { commentDate } from '../pdf/comment-date'
import type { PdfComment, Remark } from '../pdf/comments'

const WIDTH = 340
const HEIGHT = 260
const GAP = 6

/** What was written on a mark, beside it. It is plain text, whatever the file has in it. */
export default function PdfCommentCard({
  comment,
  at,
  area,
  onEnter,
  onLeave
}: {
  comment: PdfComment
  /** The mark, and the part of the window the card has to stay in. */
  at: DOMRect
  area: DOMRect
  onEnter: () => void
  onLeave: () => void
}): JSX.Element {
  const { i18n } = useTranslation()
  const width = Math.min(WIDTH, area.width - 2 * GAP)
  const below = area.bottom - at.bottom
  const above = at.top - area.top
  const side =
    below > HEIGHT + GAP || (below >= above && below > HEIGHT / 2)
      ? { top: at.bottom + GAP, maxHeight: Math.min(HEIGHT, below - 2 * GAP) }
      : above > HEIGHT / 2
        ? {
            bottom: window.innerHeight - at.top + GAP,
            maxHeight: Math.min(HEIGHT, above - 2 * GAP)
          }
        : // Something as high as the window: over its lower end.
          { bottom: window.innerHeight - area.bottom + GAP, maxHeight: HEIGHT }
  const left = Math.max(area.left + GAP, Math.min(at.left, area.right - width - GAP))
  const remark = ({ author, date, text }: Remark, key?: number): JSX.Element => {
    const when = commentDate(date, i18n.language)
    return (
      <div key={key} className={key === undefined ? '' : 'mt-2 border-l-2 border-line pl-2.5'}>
        {(author || when) && (
          <p className="flex gap-2 text-ui-caption text-muted">
            {author && (
              <span dir="auto" className="truncate font-medium text-ink">
                {author}
              </span>
            )}
            <span className="shrink-0">{when}</span>
          </p>
        )}
        <p dir="auto" className="whitespace-pre-wrap break-words leading-ui-text">
          {text}
        </p>
      </div>
    )
  }

  return (
    <div
      className="fixed z-20 overflow-y-auto overscroll-contain rounded-card border border-control-line bg-canvas px-3 py-2 text-ui-body text-ink shadow-xl"
      style={{ ...side, left, width: 'max-content', maxWidth: width }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      role="status"
      data-comment-card
    >
      {comment.text && remark(comment)}
      {comment.replies.map(remark)}
    </div>
  )
}
