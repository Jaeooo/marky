import type { PlacedReference } from './captions'
import { referencesIn } from './references'

const UNDERLINE = 'muni-pdf-reference'

/** A reference, and where it is in the text nodes of its line and the ones beside it. */
interface Found {
  reference: PlacedReference
  from: [Text, number]
  to: [Text, number]
}

/** By the line under the mouse: read once, and the same object as long as the page is drawn. */
const read = new WeakMap<Element, Found[]>()

function referencesOf(line: Element, page: number): Found[] {
  let text = ''
  const nodes: { node: Text; start: number }[] = []
  let lineStart = 0
  let lineEnd = 0
  // "Fig." can end a line and its number begin the next.
  for (const part of [line.previousElementSibling, line, line.nextElementSibling]) {
    if (part === line) lineStart = text.length
    for (const piece of part?.children ?? []) {
      const node = piece.firstChild
      if (!(node instanceof Text)) continue
      nodes.push({ node, start: text.length })
      text += node.data
    }
    if (part === line) lineEnd = text.length
    text += ' '
  }
  const place = (at: number): [Text, number] => {
    const { node, start } = nodes.findLast(({ start }) => start <= at)!
    return [node, Math.min(at - start, node.length)]
  }
  return referencesIn(text)
    .filter(({ start, end }) => end > lineStart && start < lineEnd)
    .map(({ kind, number, start, end }) => {
      const [last, at] = place(end - 1)
      return {
        reference: { kind, number, page, text: text.slice(start, lineEnd).replace(/\s/g, '') },
        from: place(start),
        to: [last, at + 1]
      }
    })
}

/** The line of text at a point; letters can be pieces of their own, with a hair of paper between. */
function lineAt(target: EventTarget | null, x: number, y: number): Element | null | undefined {
  if (!(target instanceof Element)) return
  const pieces = target.matches('.pdf-text-layer')
    ? [document.elementFromPoint(x - 2, y), document.elementFromPoint(x + 2, y)]
    : [target]
  return pieces.map((piece) => piece?.closest('.pdf-text-line')).find(Boolean)
}

/** One box for each line that a range is on. */
function linesOf(range: Range): DOMRect[] {
  const lines: DOMRect[] = []
  for (const rect of range.getClientRects()) {
    const last = lines.at(-1)
    if (!last || rect.top >= last.bottom || rect.bottom <= last.top) {
      lines.push(rect)
      continue
    }
    const left = Math.min(last.left, rect.left)
    const top = Math.min(last.top, rect.top)
    lines[lines.length - 1] = new DOMRect(
      left,
      top,
      Math.max(last.right, rect.right) - left,
      Math.max(last.bottom, rect.bottom) - top
    )
  }
  return lines
}

/** The "Figure 3" at a point of the window in the text of a page, if no link is on it. */
export function referenceAt(
  target: EventTarget | null,
  x: number,
  y: number
): { reference: PlacedReference; range: Range; at: DOMRect } | undefined {
  const line = lineAt(target, x, y)
  const page = line?.closest<HTMLElement>('[data-pdf-page]')
  if (!line || !page) return
  let found = read.get(line)
  if (!found) read.set(line, (found = referencesOf(line, Number(page.dataset.pdfPage))))
  for (const { reference, from, to } of found) {
    const range = document.createRange()
    range.setStart(...from)
    range.setEnd(...to)
    const rects = linesOf(range)
    const at = rects.find((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
    if (!at) continue
    for (const link of page.querySelectorAll('.pdf-link')) {
      const box = link.getBoundingClientRect()
      const apart = (r: DOMRect): boolean =>
        box.right <= r.left || box.left >= r.right || box.bottom <= r.top || box.top >= r.bottom
      if (!rects.every(apart)) return
    }
    return { reference, range, at }
  }
  return
}

/** The sign that a reference leads somewhere, while the mouse is on it. */
export function underline(range?: Range): void {
  if (range) CSS.highlights.set(UNDERLINE, new Highlight(range))
  else CSS.highlights.delete(UNDERLINE)
}
