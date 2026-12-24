import { useMemo, type ReactNode } from 'react'
import { pageName, widestPages } from '../../../shared/page-labels'

/** The most room one name gets; a longer one is cut. */
export const NAME_ROOM = 'max-w-[min(8rem,12vw)]'

/** Holds the bar's page names in the room of the widest, so the buttons beside them stay put. */
export default function PdfPageRoom({
  labels,
  spread,
  children
}: {
  labels: string[] | null
  spread: boolean
  children: ReactNode
}): JSX.Element {
  const widest = useMemo(() => labels && widestPages(labels, spread), [labels, spread])
  if (!labels || !widest) return <>{children}</>
  const total = labels.length
  // The last pages have the longest numbers.
  const place = widest.length > 1 ? `${total - 1}–${total}` : total
  return (
    <span className="grid tabular-nums">
      <span className="invisible flex whitespace-pre [grid-area:1/1]" aria-hidden="true">
        {widest.map((page, i) => (
          <span key={page} className={`truncate pl-1 pr-px ${NAME_ROOM}`}>
            {i > 0 && '–'}
            {pageName(labels, page)}
          </span>
        ))}
        <span className="ml-1">{`(${place} / ${total})`}</span>
      </span>
      <span className="flex w-0 min-w-full justify-center [grid-area:1/1] [&>*]:min-w-0">
        {children}
      </span>
    </span>
  )
}
