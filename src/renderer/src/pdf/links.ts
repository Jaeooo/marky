import type { PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { i18n } from '../i18n'

/** A web or mail address, or a place in this PDF as the file describes it. */
export type PdfLink =
  | { url: string }
  | {
      dest: unknown
      /** How much from there on is to be seen, in points, and which end if not all fits. */
      part?: { height: number; end: 'top' | 'bottom' }
    }

const links = new WeakMap<Element, PdfLink>()

/**
 * Puts a page's links over it. The mouse goes through them to the text, so a drag selects
 * text that is a link too; PdfLinks.tsx finds the link under the mouse with linkAt.
 */
export async function addPdfLinks(
  page: PDFPageProxy,
  viewport: PageViewport,
  container: HTMLElement,
  isCurrent: () => boolean
): Promise<void> {
  const annotations = await page.getAnnotations()
  if (!isCurrent()) return
  const layer = document.createElement('div')
  layer.className = 'pdf-links'
  for (const { subtype, url, dest, rect } of annotations) {
    if (subtype !== 'Link' || (!url && !dest)) continue
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect)
    // A button for a place in the PDF: with an href, "Open Link" would load the file again.
    const element = document.createElement(url ? 'a' : 'button')
    element.className = 'pdf-link'
    if (url) element.setAttribute('href', url)
    element.setAttribute('aria-label', url ?? i18n.t('viewer.pdfLink'))
    // In parts of the page, so they stay in place while a resize scales it.
    element.style.left = `${(Math.min(x1, x2) / viewport.width) * 100}%`
    element.style.top = `${(Math.min(y1, y2) / viewport.height) * 100}%`
    element.style.width = `${(Math.abs(x2 - x1) / viewport.width) * 100}%`
    element.style.height = `${(Math.abs(y2 - y1) / viewport.height) * 100}%`
    links.set(element, url ? { url } : { dest })
    layer.append(element)
  }
  if (layer.childElementCount) container.append(layer)
}

/** The link at a point of the window, if `target`, what the mouse is on there, is in a page. */
export function linkAt(
  target: EventTarget | null,
  x: number,
  y: number
): { element: HTMLElement; link: PdfLink } | undefined {
  if (!(target instanceof Element)) return
  const page = target.closest('[data-pdf-page]')
  for (const element of page?.querySelectorAll<HTMLElement>('.pdf-link') ?? []) {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    const link = links.get(element)
    // The keyboard presses the link itself, with no point.
    if (link && (element === target || (x >= left && x <= right && y >= top && y <= bottom)))
      return { element, link }
  }
  return
}

/** Where a link in the PDF leads: a page, and the point in it, if it names one. */
export async function resolveDestination(
  doc: Pick<PDFDocumentProxy, 'getDestination' | 'getPageIndex'>,
  dest: unknown
): Promise<{ page: number; x: number; y: number | null } | null> {
  try {
    const place = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    if (!Array.isArray(place) || place[0] == null) return null
    const [target, kind, ...at] = place
    // A page is named by reference, or (rarely) by index.
    const page = (typeof target === 'number' ? target : await doc.getPageIndex(target)) + 1
    const number = (value: unknown): number | null => (typeof value === 'number' ? value : null)
    if (kind?.name === 'XYZ') return { page, x: number(at[0]) ?? 0, y: number(at[1]) }
    if (kind?.name === 'FitH' || kind?.name === 'FitBH') return { page, x: 0, y: number(at[0]) }
    if (kind?.name === 'FitR') return { page, x: number(at[0]) ?? 0, y: number(at[3]) }
    return { page, x: 0, y: null }
  } catch {
    return null
  }
}

/** How far down its page a destination is, from 0 to 1. */
export function destinationTop(
  { x, y }: { x: number; y: number | null },
  viewport: PageViewport
): number {
  if (y === null) return 0
  const [, top] = viewport.convertToViewportPoint(x, y)
  return Math.min(1, Math.max(0, top / viewport.height))
}
