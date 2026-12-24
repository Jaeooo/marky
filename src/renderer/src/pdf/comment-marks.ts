import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import { i18n } from '../i18n'
import { pageComments, type PdfComment } from './comments'
import { unite } from './crop'
import type { PageBox } from './viewport'

/** Left, top, right, bottom, in parts of the page as it shows. */
type Place = [number, number, number, number]

const marks = new WeakMap<Element, { comment: PdfComment; places: Place[] }>()
/** The mouse this near to a mark is on it, in pixels: a line is thin. */
const SLACK = 2
/** A mark up to this high is kept free of its card; of a higher one only the line under the mouse. */
const KEPT_FREE = 120
const NOTE_PICTURE =
  '<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M4 3h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-4.5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="currentColor"/><path d="M6 7.5h10M6 11.5h6.5"/></svg>'

export function placeOn(viewport: PageViewport, area: PageBox): Place {
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(area)
  return [
    Math.min(x1, x2) / viewport.width,
    Math.min(y1, y2) / viewport.height,
    Math.max(x1, x2) / viewport.width,
    Math.max(y1, y2) / viewport.height
  ]
}

/** A note in a margin that is cut off is moved to the edge of what shows. */
function movedInside([left, top, right, bottom]: Place): Place {
  const x = Math.min(0, 1 - right) || Math.max(0, -left)
  const y = Math.min(0, 1 - bottom) || Math.max(0, -top)
  return [left + x, top + y, right + x, bottom + y]
}

/**
 * Puts a page's comments over it, as links.ts does with its links: the mouse goes through a
 * mark to the text, the keyboard stops at it, and PdfComments.tsx finds it with commentAt.
 */
export async function addPdfComments(
  page: PDFPageProxy,
  viewport: PageViewport,
  container: HTMLElement,
  isCurrent: () => boolean
): Promise<void> {
  const comments = await pageComments(page)
  if (!isCurrent() || !comments.length) return
  const layer = document.createElement('div')
  layer.className = 'pdf-comments'
  for (const comment of comments) {
    const element = document.createElement('button')
    element.className = comment.note ? 'pdf-comment pdf-comment-note' : 'pdf-comment'
    element.dataset.comment = comment.id
    const text = comment.text || comment.replies[0].text
    element.setAttribute('aria-label', i18n.t('viewer.pdfComment', { text: text.slice(0, 500) }))
    const places = comment.areas.map((area) => placeOn(viewport, area))
    if (comment.icon) {
      places[0] = movedInside(places[0])
      element.style.color = comment.icon
      element.innerHTML = NOTE_PICTURE
    }
    const [left, top, right, bottom] = unite(places)
    element.style.left = `${left * 100}%`
    element.style.top = `${top * 100}%`
    element.style.width = `${(right - left) * 100}%`
    element.style.height = `${(bottom - top) * 100}%`
    marks.set(element, { comment, places })
    layer.append(element)
  }
  container.append(layer)
}

export interface CommentHit {
  element: HTMLElement
  comment: PdfComment
  /** What the card is put beside: the mark in the window, or a line of it. */
  at: DOMRect
}

/** All of a mark that is on a page now. */
export function hitOf(element: HTMLElement): CommentHit | undefined {
  const mark = marks.get(element)
  return mark && { element, comment: mark.comment, at: element.getBoundingClientRect() }
}

/** The comment at a point of the window, if `target`, what the mouse is on there, is in a page. */
export function commentAt(
  target: EventTarget | null,
  x: number,
  y: number
): CommentHit | undefined {
  if (!(target instanceof Element)) return
  const page = target.closest('[data-pdf-page]')
  const sheet = page?.getBoundingClientRect()
  let best: CommentHit | undefined
  for (const element of page?.querySelectorAll<HTMLElement>('.pdf-comment') ?? []) {
    for (const [left, top, right, bottom] of marks.get(element)?.places ?? []) {
      const at = new DOMRect(
        sheet!.left + left * sheet!.width,
        sheet!.top + top * sheet!.height,
        (right - left) * sheet!.width,
        (bottom - top) * sheet!.height
      )
      if (x < at.left - SLACK || x > at.right + SLACK) continue
      if (y < at.top - SLACK || y > at.bottom + SLACK) continue
      // A marked word inside a box is what is meant, not the box.
      if (best && at.width * at.height >= best.at.width * best.at.height) continue
      best = { element, comment: marks.get(element)!.comment, at }
    }
  }
  const whole = best?.element.getBoundingClientRect()
  return best && whole!.height <= KEPT_FREE ? { ...best, at: whole! } : best
}
