import type { Cover } from '../../../shared/cover'
import { Badge } from './ui'
import './FileCover.css'

/** A file's first page, or its kind when there is no picture. Always the same size. */
export default function FileCover({
  kind,
  cover,
  progress
}: {
  kind: string
  /** Undefined while the pictures are read, null when this file has none. */
  cover: Cover | null | undefined
  /** How far down the document the reader was, 0 to 1. */
  progress: number
}): JSX.Element {
  return (
    <span className="file-cover" aria-hidden="true">
      {cover === null && <Badge>{kind}</Badge>}
      {typeof cover === 'string' && (
        <img src={cover} alt="" draggable={false} data-page={kind === 'PDF' || undefined} />
      )}
      {Array.isArray(cover) && (
        <span className="file-cover-lines">
          {cover.map(({ kind, text }, index) => (
            <span key={index} data-kind={kind}>
              {text}
            </span>
          ))}
        </span>
      )}
      {progress > 0 && (
        <span className="file-cover-progress">
          <span style={{ transform: `scaleX(${Math.min(1, progress)})` }} />
        </span>
      )}
    </span>
  )
}
