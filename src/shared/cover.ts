/** One line of a text document's cover: a heading, plain text or code. */
export interface CoverLine {
  kind: 'title' | 'heading' | 'text' | 'code'
  text: string
}

/**
 * What the home screen shows of a file: a small picture (a data: URL) of a PDF's first page or
 * an image, or the first lines of a text document, which the home screen sets in its own colors.
 */
export type Cover = string | CoverLine[]

/** The home screen shows covers at half this size, or a little more. */
export const COVER_SIZE = { width: 288, height: 200 }

const MAX_LINES = 14
const MAX_LINE_LENGTH = 160
const MAX_PICTURE_LENGTH = 100_000

/** Accepts only a small, well-formed cover: it goes to disk and from there to every window. */
export function normalizeCover(value: unknown): Cover | null {
  if (typeof value === 'string')
    return value.length <= MAX_PICTURE_LENGTH &&
      /^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value)
      ? value
      : null
  if (!Array.isArray(value) || !value.length) return null
  const lines: CoverLine[] = []
  for (const line of value.slice(0, MAX_LINES)) {
    if (!['title', 'heading', 'text', 'code'].includes(line?.kind)) return null
    if (typeof line.text !== 'string') return null
    lines.push({ kind: line.kind, text: line.text.slice(0, MAX_LINE_LENGTH) })
  }
  return lines
}

/** The part of a DOM element used here; this file is also compiled without the DOM's types. */
export interface CoverElement {
  tagName: string
  textContent: string | null
  parentElement: CoverElement | null
  children: Iterable<CoverElement>
  closest(selector: string): unknown
  querySelectorAll(selector: string): Iterable<{ remove(): void }>
  cloneNode(deep: boolean): unknown
}

/**
 * The first lines of a rendered document. Main also runs this function inside HTML pages, by its
 * source text, so it must not use anything from outside its own body.
 */
export function firstLines(root: {
  getElementsByTagName(name: string): Iterable<CoverElement>
}): CoverLine[] {
  const lines: CoverLine[] = []
  let seen = 0
  // A live list: only the elements looked at are visited, however long the document is.
  for (const el of root.getElementsByTagName('*')) {
    if (lines.length >= 14 || ++seen > 3000) break
    const tag = el.tagName
    if (!/^(H[1-6]|P|LI|TR|PRE)$/.test(tag)) continue
    if (el.parentElement?.closest('p, li, tr, pre, svg')) continue
    let from = el
    if (tag !== 'PRE' && [...el.querySelectorAll('.katex-mathml')].length) {
      // KaTeX writes every formula twice, once for screen readers.
      from = el.cloneNode(true) as CoverElement
      for (const twin of from.querySelectorAll('.katex-mathml')) twin.remove()
    }
    const parts =
      tag === 'PRE'
        ? (from.textContent ?? '').slice(0, 2000).split('\n')
        : tag === 'TR'
          ? [[...from.children].map((cell) => cell.textContent?.trim()).join('   ')]
          : [(from.textContent ?? '').slice(0, 2000).replace(/\s+/g, ' ')]
    const kind =
      tag === 'PRE' ? 'code' : tag === 'H1' ? 'title' : tag[0] === 'H' ? 'heading' : 'text'
    for (const part of parts)
      if (part.trim() && lines.length < 14)
        lines.push({ kind, text: (kind === 'code' ? part.trimEnd() : part.trim()).slice(0, 160) })
  }
  return lines
}
