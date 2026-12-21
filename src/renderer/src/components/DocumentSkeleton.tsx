/** Line widths of the stand-in paragraph, varied like real text. */
const LINES = ['100%', '94%', '97%', '88%', '62%', '100%', '91%', '76%']

/**
 * Stand-in for a document whose view is still loading: a title and lines of text that
 * shimmer. It fades in after a moment, so a view that loads at once never shows it.
 */
export default function DocumentSkeleton(): JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="skeleton-appear mx-auto flex max-w-3xl flex-col gap-3 px-8 py-10"
    >
      <div className="skeleton mb-3 h-7 w-1/2" />
      {LINES.map((width, index) => (
        <div key={index} className="skeleton h-3.5" style={{ width }} />
      ))}
    </div>
  )
}
