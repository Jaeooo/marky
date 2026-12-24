import type { ReadingPosition } from '../../../shared/reading-position'
import { linkLeftBy } from './left'
import { placeAtTop, placeOf, type Place } from './places'

const linksOf = (article: Element): Element[] => [...article.querySelectorAll('a[href]')]

/** How a document's link is found again when back returns to it. */
export const linkNumber = (article: Element, link: Element): number =>
  linksOf(article).indexOf(link)

/**
 * The line where a Markdown or text document was entered: the target of the link that opened
 * it, or on the way back the link the reader had left by.
 */
export function placeOfArrival(
  scroller: Element,
  { path, hash, position }: { path: string; hash?: string; position?: ReadingPosition }
): Place | null | undefined {
  const article = scroller.querySelector('article')
  if (!article) return
  if (hash) {
    try {
      const target = document.getElementById(decodeURIComponent(hash.slice(1)))
      return target && article.contains(target) ? placeOf(target) : null
    } catch {
      return null // An invalid fragment names nothing.
    }
  }
  const link = position && linksOf(article)[linkLeftBy<number>(path, position) ?? -1]
  return link ? placeOf(link) : placeAtTop(scroller)
}
