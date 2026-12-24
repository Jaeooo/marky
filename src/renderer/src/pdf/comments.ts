import type { PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { inReadingOrder } from '../../../shared/reading-order'
import { pageViewport, type PageBox } from './viewport'

/** The parts of a pdf.js annotation that are read here. */
export interface Annotation {
  id: string
  subtype: string
  annotationFlags: number
  rect: number[]
  /** Eight numbers for each line of a marked text. */
  quadPoints?: ArrayLike<number>
  color: ArrayLike<number> | null
  hasAppearance: boolean
  titleObj?: { str: string }
  contentsObj?: { str: string }
  richText?: { str?: string } | null
  creationDate?: string | null
  modificationDate?: string | null
  inReplyTo?: string | null
  replyType?: string
  /** A review status such as "Accepted", not something written. */
  state?: string | null
}

export interface Remark {
  author: string
  /** As the file has it: see comment-date.ts. */
  date: string | null
  text: string
}

export interface PdfComment extends Remark {
  /** Unique in the document. */
  id: string
  page: number
  /** Where it is on the page: one box, or one for each line of a marked text. */
  areas: PageBox[]
  /** A note is a small picture to press; everything else marks a part of the page. */
  note: boolean
  /** The color of a mark that pdf.js does not draw, as the file has no picture of it. */
  icon: string | null
  replies: Remark[]
}

const KINDS = new Set(
  (
    'Text FreeText Line Square Circle Polygon PolyLine Highlight Underline Squiggly StrikeOut ' +
    'Stamp Caret Ink FileAttachment'
  ).split(' ')
)
/** pdf.js draws these only from a picture in the file; it makes one up for the others. */
const NEEDS_PICTURE = new Set(['Text', 'Stamp', 'Caret', 'FileAttachment'])
const HIDDEN = 2
const NOTE_COLOR = 'rgb(255 213 79)'
/** AutoCAD puts every label of a drawing in the PDF as a comment by this author. */
const DRAWING_LABEL = 'AutoCAD SHX Text'

const textOf = ({ contentsObj, richText }: Annotation): string =>
  (contentsObj?.str || richText?.str || '').replace(/\r\n?/g, '\n').trim()

const remarkOf = (annotation: Annotation): Remark => ({
  author: annotation.titleObj?.str.trim() ?? '',
  date: annotation.modificationDate ?? annotation.creationDate ?? null,
  text: textOf(annotation)
})

function areasOf({ quadPoints, rect }: Annotation): PageBox[] {
  const boxes: PageBox[] = []
  for (let i = 0; quadPoints && i + 8 <= quadPoints.length; i += 8) {
    const quad = Array.from({ length: 8 }, (_, n) => quadPoints[i + n])
    const xs = quad.filter((_, n) => n % 2 === 0)
    const ys = quad.filter((_, n) => n % 2)
    boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
  }
  return boxes.length ? boxes : [rect as PageBox]
}

/** The comments of one page, each with its replies; marks nobody wrote anything on are left out. */
export function readComments(annotations: Annotation[], page: number): PdfComment[] {
  const byId = new Map(annotations.filter((a) => KINDS.has(a.subtype)).map((a) => [a.id, a]))
  /** What a reply, or a reply to a reply, is about; the file may be wrong and go in a circle. */
  const rootOf = (annotation: Annotation): Annotation => {
    const seen = new Set([annotation])
    let root = annotation
    for (;;) {
      const parent = root.inReplyTo ? byId.get(root.inReplyTo) : undefined
      if (!parent) return root
      if (seen.has(parent)) return annotation
      seen.add(parent)
      root = parent
    }
  }
  const comments = new Map<Annotation, PdfComment>()
  const replies: [Annotation, Annotation][] = []
  for (const annotation of byId.values()) {
    const root = rootOf(annotation)
    if (root !== annotation) {
      replies.push([root, annotation])
      continue
    }
    if (annotation.annotationFlags & HIDDEN) continue
    if (annotation.titleObj?.str === DRAWING_LABEL) continue
    const { subtype, color, hasAppearance, id } = annotation
    comments.set(annotation, {
      ...remarkOf(annotation),
      id,
      page,
      areas: areasOf(annotation),
      note: subtype === 'Text' || subtype === 'FileAttachment',
      icon:
        hasAppearance || !NEEDS_PICTURE.has(subtype)
          ? null
          : color
            ? `rgb(${Array.from(color).join(' ')})`
            : NOTE_COLOR,
      replies: []
    })
  }
  const since = ({ creationDate, modificationDate }: Annotation): string =>
    creationDate ?? modificationDate ?? ''
  replies.sort(([, a], [, b]) => (since(a) < since(b) ? -1 : since(a) > since(b) ? 1 : 0))
  for (const [root, reply] of replies) {
    const comment = comments.get(root)
    if (!comment || reply.state) continue
    // Two marks that are one, such as a deleted word and what to put there. pdf.js gives
    // the second the text of the first.
    if (reply.replyType === 'Group') comment.areas.push(...areasOf(reply))
    else if (textOf(reply)) comment.replies.push(remarkOf(reply))
  }
  return [...comments.values()].filter(({ text, replies }) => text || replies.length)
}

interface PlacedText {
  str: string
  transform: number[]
  width: number
  height: number
}

/**
 * Sorts a page's comments as the page is read: by the piece of text each is at, which keeps
 * the columns of a paper apart, and from top to bottom where that says nothing.
 */
export function orderComments(
  comments: PdfComment[],
  items: object[],
  viewport: Pick<PageViewport, 'convertToViewportPoint'>
): PdfComment[] {
  const texts = inReadingOrder(items).filter((item): item is PlacedText => {
    const { str, transform } = item as Partial<PlacedText>
    return Boolean(str?.trim() && transform && transform[0] > 0 && !transform[1] && !transform[2])
  })
  const beyond = (at: number, from: number, to: number): number => Math.max(from - at, 0, at - to)
  const places = comments.map((comment) => {
    const [left, bottom, , top] = comment.areas[0]
    // The middle of a line of text or of a note, the upper edge of something bigger.
    const y = top - Math.min((top - bottom) / 2, 8)
    let nearest = Infinity
    let piece = -1
    texts.forEach(({ transform, width, height }, i) => {
      const [x, base] = transform.slice(4)
      const distance = Math.hypot(beyond(left, x, x + width), beyond(y, base, base + height))
      if (distance >= nearest) return
      nearest = distance
      piece = i
    })
    const [x, down] = viewport.convertToViewportPoint(left, y)
    return { comment, piece, line: Math.round(down / 8), x }
  })
  return places
    .sort((a, b) => a.piece - b.piece || a.line - b.line || a.x - b.x)
    .map(({ comment }) => comment)
}

const known = new WeakMap<PDFPageProxy, Promise<PdfComment[]>>()

/** A page's comments. Asked for once, so a page drawn again has its marks in the same frame. */
export function pageComments(page: PDFPageProxy): Promise<PdfComment[]> {
  let comments = known.get(page)
  if (!comments) {
    comments = page.getAnnotations().then(async (annotations) => {
      const found = readComments(annotations, page.pageNumber)
      if (found.length < 2) return found
      const { items } = await page.getTextContent({ disableNormalization: true })
      return orderComments(found, items, pageViewport(page, 1))
    })
    known.set(page, comments)
  }
  return comments
}

/** Comments found later wait this long before they are told, in ms, so a long list grows calmly. */
const TELL_MS = 300

/** Pages are read for this long at a time, in ms; then whatever else there is to do goes first. */
const TURN_MS = 8

/** Reads the whole document in small steps, while nothing else is to be done. */
export async function scanComments(
  doc: Pick<PDFDocumentProxy, 'numPages' | 'getPage'>,
  tell: (comments: PdfComment[], done: boolean) => void,
  signal: AbortSignal
): Promise<void> {
  let found: PdfComment[] = []
  let told = 0
  let toldAt = -Infinity
  let turnEnds = 0
  for (let page = 1; page <= doc.numPages; page++) {
    if (performance.now() >= turnEnds) {
      // Not forever: a page that is being scrolled may never be idle.
      await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 500 }))
      if (signal.aborted) return
      turnEnds = performance.now() + TURN_MS
    }
    try {
      const comments = await pageComments(await doc.getPage(page))
      if (comments.length) found = [...found, ...comments]
    } catch {
      // A damaged page has no comments; the others still have theirs.
    }
    if (signal.aborted) return
    if (found.length > told && performance.now() - toldAt > TELL_MS) {
      told = found.length
      toldAt = performance.now()
      tell(found, false)
    }
  }
  tell(found, true)
}
