import { join, lineFrom, middle, pieceFrom, runAround, titleLine, type Box } from './lines'

/** A line of the document, from the corner of an element that moves with it, in its units. */
export interface Place extends Box {
  anchor: Element
}

/** A place on a PDF page, in parts of the page from 0 to 1. */
export interface PagePlace {
  page: number
  top: number
  left: number
}

/** Text further below a place than this part of the page is not what the place names. */
const REACH = 0.15
/** How much of a line may be cut off at the top of the view, in px. */
const TOP = 8

/** What the document's zoom multiplies: a PDF page grows as a whole, a text wraps anew. */
export const unitOf = (anchor: Element): number =>
  anchor.hasAttribute('data-pdf-page')
    ? anchor.getBoundingClientRect().width
    : anchor.currentCSSZoom

function placeOn(anchor: Element, box: Box | null): Place | null {
  const { left, top, width } = anchor.getBoundingClientRect()
  if (!box || !width) return null
  const unit = unitOf(anchor)
  return {
    anchor,
    left: (box.left - left) / unit,
    top: (box.top - top) / unit,
    right: (box.right - left) / unit,
    bottom: (box.bottom - top) / unit
  }
}

const isShown = ({ width, height }: DOMRect): boolean => width > 0 && height > 4

/** Boxes of the text from a height on, passing over all that ends above it. */
function* textBoxes(root: Element, y: number): Generator<{ box: DOMRect; element: Element }> {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (!(node instanceof Element))
        return node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
      if (node.matches('button, .katex-mathml')) return NodeFilter.FILTER_REJECT
      const { height, bottom } = node.getBoundingClientRect()
      return height && bottom <= y ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    }
  })
  const range = document.createRange()
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement!
    range.selectNodeContents(walker.currentNode)
    for (const box of range.getClientRects()) if (isShown(box)) yield { box, element }
  }
}

/** The first line of a document's text at or below a height in the window. */
function lineBelow(article: Element, y: number): Place | null {
  // Held by the element it begins in: the article grows when a picture arrives.
  let anchor: Element | undefined
  const boxes = function* (): Generator<Box> {
    for (const { box, element } of textBoxes(article, y)) {
      if (middle(box) >= y) anchor ??= element
      yield box
    }
  }
  const line = lineFrom(boxes(), y)
  return anchor ? placeOn(anchor, line) : null
}

/** Where a link to an element of the document leads: a heading, or the line it is in. */
export function placeOf(target: Element): Place | null {
  const article = target.closest('article')
  if (/^H[1-6]$/.test(target.tagName)) {
    const range = document.createRange()
    range.selectNodeContents(target)
    return placeOn(target, range.getBoundingClientRect())
  }
  return article && lineBelow(article, target.getBoundingClientRect().top)
}

/** The first line of a range. */
export function placeOfRange(range: Range): Place | null {
  const element = range.startContainer.parentElement
  return (
    element &&
    placeOn(
      element.closest('[data-pdf-page]') ?? element,
      lineFrom([...range.getClientRects()].filter(isShown))
    )
  )
}

const pageElement = (scroller: Element, page: number): Element | null =>
  scroller.querySelector(`[data-pdf-page="${page}"]`)

/** The lines of a page's text with the boxes of their pieces; undefined until it is drawn. */
function pageLines(page: Element | null): { text: string; pieces: Box[] }[] | undefined {
  const lines = page?.querySelectorAll('.pdf-text-line')
  if (!lines?.length || !page?.querySelector('canvas[data-drawn]')) return
  return [...lines].map((line) => ({
    text: line.textContent ?? '',
    pieces: [...line.querySelectorAll('span')]
      .filter((piece) => piece.textContent?.trim())
      .map((piece) => piece.getBoundingClientRect())
      .filter(isShown)
  }))
}

/** The line at a place on a PDF page; undefined until the page is drawn. */
export function placeOnPage(scroller: Element, place: PagePlace): Place | null | undefined {
  const page = pageElement(scroller, place.page)
  const lines = pageLines(page)
  if (!page || !lines) return
  const { left, top, width, height } = page.getBoundingClientRect()
  const point = { x: left + place.left * width, y: top + place.top * height }
  const piece = pieceFrom(
    lines.flatMap((line) => line.pieces),
    point,
    REACH * height
  )
  const line = piece && lines.find(({ pieces }) => pieces.includes(piece))
  return line ? placeOn(page, runAround(piece, line.pieces)) : null
}

/** Where a link stands on its page. */
export function placeOfLink(link: Element): PagePlace | null {
  const page = link.closest('[data-pdf-page]')
  if (!page) return null
  const at = link.getBoundingClientRect()
  const { left, top, width, height } = page.getBoundingClientRect()
  return {
    page: Number(page.getAttribute('data-pdf-page')),
    top: (at.top - top) / height,
    left: (at.left - left) / width
  }
}

/** The heading an outline entry of a PDF names; the entry itself gives only its page. */
export function headingOnPage(
  scroller: Element,
  number: number,
  title: string
): Place | null | undefined {
  const page = pageElement(scroller, number)
  const lines = pageLines(page)?.filter(({ pieces }) => pieces.length)
  if (!page || !lines) return
  const at = titleLine(
    lines.map(({ text, pieces }) => ({
      text,
      height: Math.max(...pieces.map((piece) => piece.bottom - piece.top))
    })),
    title
  )
  return lines[at] ? placeOn(page, lines[at].pieces.reduce(join)) : null
}

/** The line at the top of the view; null where that is the top of the document or of a page. */
export function placeAtTop(scroller: Element): Place | null | undefined {
  const view = scroller.getBoundingClientRect().top
  const pages = [...scroller.querySelectorAll('[data-pdf-page]')]
  if (!pages.length) {
    const article = scroller.querySelector('article')
    if (!article) return
    return scroller.scrollTop < TOP ? null : lineBelow(article, view + TOP)
  }
  const page = pages.find((page) => page.getBoundingClientRect().bottom > view + TOP)
  const { top, height } = page?.getBoundingClientRect() ?? { top: view, height: 0 }
  if (!page || top > view - TOP) return null
  const number = Number(page.getAttribute('data-pdf-page'))
  return placeOnPage(scroller, { page: number, top: (view + TOP - top) / height, left: 0 })
}
