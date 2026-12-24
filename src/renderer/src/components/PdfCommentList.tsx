import { pageName } from '../../../shared/page-labels'
import type { PdfComment } from '../pdf/comments'
import { Button } from './ui'

/** Enough for the lines that show. A comment can be as long as its writer liked. */
const START = 300
const oneLine = (text: string): string => text.slice(0, START).replace(/\s+/g, ' ')

/** The sidebar's list of the comments in the PDF, in reading order; a press goes to one. */
export default function PdfCommentList({
  comments,
  labels,
  onSelect
}: {
  comments: PdfComment[]
  labels: string[] | null
  onSelect: (comment: PdfComment) => void
}): JSX.Element {
  return (
    <ul>
      {comments.map((comment) => (
        <li
          key={comment.id}
          style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 3.5rem' }}
        >
          <Button size="none" onClick={() => onSelect(comment)} className="sidebar-row">
            {comment.text && (
              <span dir="auto" className="line-clamp-3 whitespace-normal break-words">
                {oneLine(comment.text)}
              </span>
            )}
            <span className="block truncate text-ui-caption text-muted">
              {[`p. ${pageName(labels, comment.page)}`, comment.author].filter(Boolean).join(' · ')}
            </span>
            {comment.replies.map(({ author, text }, i) => (
              <span
                key={i}
                dir="auto"
                className="mt-1 line-clamp-2 whitespace-normal break-words border-l-2 border-line pl-2 text-ui-caption"
              >
                {author && <span className="mr-1.5 text-muted">{author}</span>}
                {oneLine(text)}
              </span>
            ))}
          </Button>
        </li>
      ))}
    </ul>
  )
}
