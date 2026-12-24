import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfLink } from './links'
import { referencesIn, type Reference } from './references'
import { pageViewport } from './viewport'

/** Text on one line without a wide gap, in the units of the page at scale 1, y down. */
export interface Line {
  text: string
  left: number
  right: number
  /** The baseline. */
  y: number
  /** The letters' size. */
  size: number
}

/** Where a figure, table or equation is, with the part of the page that shows it. */
export interface Caption extends Reference {
  /** Its line from its number's word on, without spaces. */
  text: string
  /** It may be a sentence that ends or begins there: taken only if no better one is found. */
  unsure: boolean
  x: number
  top: number
  bottom: number
  /** The end that has to show if the part is too tall. */
  end: 'top' | 'bottom'
}

/** The parts of a pdf.js text item this needs; its marked-content items have none of them. */
interface Piece {
  str: string
  transform: number[]
  width: number
  height: number
}

/** The upright text of a page as lines; a gap as wide as a letter is high ends one. */
export function linesOf(items: readonly object[], transform: number[]): Line[] {
  const [a, b, c, d, e, f] = transform
  const pieces: Line[] = []
  for (const item of items) {
    if (!('str' in item)) continue
    const { str, transform: t, width, height } = item as Piece
    // Upright as it shows, on a page that is turned too.
    const right = a * t[0] + c * t[1]
    const slope = b * t[0] + d * t[1]
    if (!str.trim() || right <= 0 || Math.abs(slope) > right / 20) continue
    const left = a * t[4] + c * t[5] + e
    const scale = Math.hypot(a, b)
    pieces.push({
      text: str,
      left,
      right: left + width * scale,
      y: b * t[4] + d * t[5] + f,
      size: height * scale
    })
  }
  pieces.sort((one, two) => one.y - two.y)
  const rows: Line[][] = []
  for (const piece of pieces) {
    const row = rows.at(-1)
    if (row && piece.y - row[0].y < 0.35 * Math.max(piece.size, row[0].size)) row.push(piece)
    else rows.push([piece])
  }
  return rows.flatMap((row) => {
    const lines: Line[] = []
    for (const piece of row.sort((one, two) => one.left - two.left)) {
      const line = lines.at(-1)
      const gap = line && piece.left - line.right
      if (!line || gap! > Math.max(line.size, piece.size)) {
        lines.push({ ...piece })
        continue
      }
      line.text += (gap! > 0.15 * piece.size ? ' ' : '') + piece.text
      line.right = Math.max(line.right, piece.right)
      if (piece.size > line.size) Object.assign(line, { size: piece.size, y: piece.y })
    }
    return lines
  })
}

const middle = (values: number[]): number | undefined =>
  values.sort((a, b) => a - b)[values.length >> 1]
const sameSize = (a: Line, b: Line): boolean => Math.abs(a.size - b.size) < 0.08 * a.size

/** "그림 3은", "<표 1>의": a sentence goes on after the number. */
const PARTICLE =
  /^\s*(?:은|는|이|가|을|를|과|와|의|에서?|에는|으?로|처럼|부터|까지|도|및|참[조고])(?=[\s,.)]|$)/
/** The end of an entry in a list of figures: dots, or a number away from the title. */
const ENTRY_END = /(?:\.\s*){3,}\d*\s*$|…\s*\d*\s*$/

/** The captions and equation numbers among the lines of a page. */
export function captionsIn(lines: Line[]): Caption[] {
  const labels = lines.flatMap((line) => {
    const open = /^\s*[[<〈【《]?\s*/.exec(line.text)![0].length
    const label = referencesIn(line.text)[0]
    if (!label || label.start !== open || label.kind === 'equation') return []
    const rest = line.text.slice(label.end)
    const [sign] = /^\s*(?:[:：.．|—–―]|[\]>〉】》][:.]?)/.exec(rest) ?? ['']
    const after = rest.slice(sign.length)
    if (PARTICLE.test(after)) return []
    // Without a sign, "Figure 3 Spacing" is a title and "Figure 3 shows" is a sentence.
    if (!sign && after.trim() && !/^\s+["“'‘]?[A-Z가-힣]/.test(after)) return []
    return [{ line, label, sign }]
  })
  const numbers = lines.filter((line) => /^\(.{1,9}\)$/.test(line.text.trim()))
  if (!labels.length && !numbers.length) return []

  const long = lines.filter((line) => line.text.length >= 20)
  const width = middle(long.map((line) => line.right - line.left)) ?? Infinity
  const starts = new Set(labels.map(({ line }) => line))
  /** Text of the document, and not of a figure or a table. */
  const isBody = (line: Line): boolean =>
    starts.has(line) || (line.text.length >= 20 && line.right - line.left >= 0.7 * width)
  /** The closest line above (-1) or below (1) in the same column. */
  const next = (from: Line, way: 1 | -1, wanted = (_: Line): boolean => true): Line | undefined => {
    let best: Line | undefined
    for (const line of lines) {
      const away = (line.y - from.y) * way
      if (away <= 0.35 * from.size || line.right <= from.left || line.left >= from.right) continue
      if ((!best || away < (best.y - from.y) * way) && wanted(line)) best = line
    }
    return best
  }
  let spacing: number | undefined
  /** Between two lines of a paragraph, as a part of the letters' size. */
  const usualSpacing = (): number =>
    (spacing ??= Math.min(
      2.5,
      middle(
        long.flatMap((line) => {
          const below = next(line, 1)
          return below && sameSize(line, below) ? [(below.y - line.y) / line.size] : []
        })
      ) ?? 1.4
    ))
  const follows = (above: Line | undefined, line: Line | undefined): boolean =>
    Boolean(
      above && line && sameSize(line, above) && line.y - above.y < 1.15 * usualSpacing() * line.size
    )

  const captions: Caption[] = []
  for (const { line, label, sign } of labels) {
    const { size } = line
    const inParagraph = follows(next(line, -1), line)
    if (inParagraph && !sign) continue
    // A list of figures: its page numbers, or one entry under the other.
    const number = lines.some(
      (other) =>
        Math.abs(other.y - line.y) < 0.35 * size &&
        other.left > line.right &&
        /^[\s.]*\d{1,4}\s*$/.test(other.text)
    )
    const neighbors = labels.some(
      (other) =>
        other.line !== line &&
        other.label.kind === label.kind &&
        Math.abs(other.line.left - line.left) < size &&
        Math.abs(other.line.y - line.y) < 2.2 * size
    )
    if (ENTRY_END.test(line.text) || number || neighbors) continue

    let last = line
    let second = line
    for (let i = 0; i < 8; i++) {
      const below = next(last, 1)
      if (!below || starts.has(below) || !follows(last, below)) break
      if (last === line) second = below
      last = below
    }
    const above = next(line, -1, isBody)
    const below = next(last, 1, isBody)
    const textAbove = above !== undefined && line.y - above.y < 3 * size
    const textBelow = below !== undefined && below.y - last.y < 3 * size
    // A figure is above its caption and a table below, unless text is there and not opposite.
    const up = label.kind === 'figure' ? !textAbove || textBelow : textBelow && !textAbove
    captions.push({
      kind: label.kind,
      number: label.number,
      text: line.text.slice(label.start).replace(/\s/g, ''),
      unsure: inParagraph,
      x: line.left,
      top: up ? (above ? above.y + 0.5 * above.size : 0) : line.y - 1.6 * size,
      bottom: up ? second.y + size : below ? below.y - 1.2 * below.size : last.y + 20 * size,
      end: up ? 'bottom' : 'top'
    })
  }

  for (const line of numbers) {
    const [found] = referencesIn(`Eq. ${line.text.trim()}`)
    if (!found) continue
    const { size } = line
    const near = lines.filter((other) => Math.abs(other.y - line.y) < 0.35 * size)
    if (near.some(({ left }) => left > line.left && left - line.right < 3 * size)) continue
    // The last column of a table has numbers beside it.
    const beside = near.filter(({ right }) => right <= line.left).at(-1)
    if (beside && /^[\s\d.,()%*−–-]+$/.test(beside.text)) continue
    const formula = lines.some(
      ({ right, y }) => right <= line.left && Math.abs(y - line.y) < 2.5 * size
    )
    const atEdge = long.filter(({ right }) => Math.abs(right - line.right) < 0.7 * size).length > 1
    if (!formula && !atEdge) continue
    // One line of the text before it, whole.
    const first = next(line, -1)
    const before = first && next(first, -1)
    const text = before && line.y - before.y < 8 * size
    captions.push({
      kind: 'equation',
      number: found.number,
      text: '',
      unsure: !formula || !atEdge,
      x: line.left,
      top: text ? before.y + 0.5 * before.size : line.y - 5 * size,
      bottom: line.y + 4 * size,
      end: 'top'
    })
  }
  return captions
}

/** A reference on a page, with the rest of its line from it on. */
export interface PlacedReference extends Reference {
  page: number
  text: string
}

export interface CaptionFinder {
  /** What `find` has found: null for nothing, undefined before it has ended. */
  known: (reference: PlacedReference) => PdfLink | null | undefined
  /** Reads the pages, the closest first and each once, for as long as `wanted`. */
  find: (reference: PlacedReference, wanted: () => boolean) => Promise<PdfLink | null | undefined>
}

export function captionFinder(doc: Pick<PDFDocumentProxy, 'numPages' | 'getPage'>): CaptionFinder {
  type Page = { captions: Caption[]; viewport: PageViewport }
  const pages = new Map<number, Promise<Page | undefined>>()
  const results = new WeakMap<PlacedReference, PdfLink | null>()
  const load = async (number: number): Promise<Page> => {
    const page = await doc.getPage(number)
    const viewport = pageViewport(page, 1)
    const { items } = await page.getTextContent()
    return { captions: captionsIn(linesOf(items, viewport.transform)), viewport }
  }
  const read = (number: number): Promise<Page | undefined> => {
    let page = pages.get(number)
    // A damaged page is passed over.
    if (!page) pages.set(number, (page = load(number).catch(() => undefined)))
    return page
  }
  return {
    known: (reference) => results.get(reference),
    find: async (reference, wanted) => {
      const { kind, number: name, page: from } = reference
      let result: PdfLink | null = null
      // On a line that may be the caption itself, only a sure one is better.
      let maybeItself = false
      for (let away = 0; away < doc.numPages; away++)
        for (const number of away ? [from + away, from - away] : [from]) {
          if (number < 1 || number > doc.numPages) continue
          if (!wanted()) return
          const page = await read(number)
          const same = page?.captions.filter((it) => it.kind === kind && it.number === name)
          const caption = same?.find((it) => !it.unsure) ?? same?.[0]
          if (!page || !caption || (caption.unsure && (result || maybeItself))) continue
          const { text, unsure, x, top, bottom, end } = caption
          const itself = number === from && text !== '' && reference.text.startsWith(text)
          if (itself) maybeItself = true
          else
            result = {
              dest: [number - 1, { name: 'XYZ' }, ...page.viewport.convertToPdfPoint(x, top)],
              part: { height: bottom - top, end }
            }
          if (unsure) continue
          results.set(reference, (result = itself ? null : result))
          return result
        }
      results.set(reference, result)
      return result
    }
  }
}
