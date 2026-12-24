import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { BoxOf } from './crop'
import {
  bodyText,
  guessHeadings,
  needsWeight,
  PAGES_AT_ONCE,
  pageLines,
  type BodyText,
  type GuessedHeading,
  type PagePoint,
  type PageText
} from './heading-guess'
import { destinationTop } from './links'
import type { PdfOutlineItem } from './outline'
import { pageViewport } from './viewport'

/** The reader stopped scrolling this long ago before the next page is read, in ms. */
const STILL_MS = 300
/** Pages opened only to learn which fonts are bold. */
const MAX_FONT_PAGES = 10
/** A font that takes longer than this counts as not bold, in ms. */
const FONT_MS = 2000

const BOLD = /bold|black|heavy|demi|medi$|cmbx|cmssbx|[-_,]bd|headline|견고딕/i

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const idle = (): Promise<unknown> =>
  new Promise((resolve) => requestIdleCallback(resolve, { timeout: 1000 }))

/**
 * An outline for a PDF without one, from its text. It reads one page at a time, once the
 * pages in `area` are drawn and while the reader does not scroll, as pdf.js reads and draws
 * with the same worker. Empty when the text shows no clear headings, or after `signal`.
 */
export async function guessPdfOutline(
  doc: PDFDocumentProxy,
  area: HTMLElement,
  signal: AbortSignal
): Promise<PdfOutlineItem[]> {
  let scrolled = 0
  area.addEventListener('scroll', () => (scrolled = performance.now()), { passive: true, signal })
  /** Waits for a quiet moment; false when the document is closed. */
  const quiet = async (): Promise<boolean> => {
    while (
      !signal.aborted &&
      (performance.now() - scrolled < STILL_MS || !area.querySelector('canvas[data-drawn]'))
    )
      await wait(100)
    if (!signal.aborted) await idle()
    return !signal.aborted
  }

  const pages: PageText[] = []
  for (let number = 1; number <= doc.numPages; number++) {
    if (!(await quiet())) return []
    const page = await doc.getPage(number)
    const view = page.getViewport({ scale: 1 })
    const { items } = await page.getTextContent()
    pages.push({ height: view.height, lines: pageLines(items, view.transform) })
  }
  if (!(await quiet())) return []
  const body = bodyText(pages)
  if (!body) return []
  const bold = await boldFonts(doc, pages, body, quiet)
  const steps = guessHeadings(pages, body, (font) => bold.has(font))
  for (;;) {
    if (!(await quiet())) return []
    const { done, value } = steps.next()
    if (done) return value.map(toItem)
  }
}

const toItem = (heading: GuessedHeading, index: number): PdfOutlineItem => ({
  ...heading,
  id: `pdf-guess-${index}`,
  guessed: true
})

/** The bold ones of the fonts that decide on a heading. Only a page's drawing names its fonts. */
async function boldFonts(
  doc: PDFDocumentProxy,
  pages: PageText[],
  body: BodyText,
  quiet: () => Promise<boolean>
): Promise<Set<string>> {
  const bold = new Set<string>()
  const asked = new Set<string>()
  let opened = 0
  for (const [index, { lines }] of pages.entries()) {
    if (index % PAGES_AT_ONCE === PAGES_AT_ONCE - 1 && !(await quiet())) break
    const fonts = lines.filter((line) => needsWeight(line, body)).flatMap((line) => line.fonts)
    const unknown = [...new Set(fonts)].filter((font) => !asked.has(font))
    if (!unknown.length) continue
    const page = await doc.getPage(index + 1)
    const open = !unknown.every((font) => page.commonObjs.has(font))
    if (open) {
      if (opened++ >= MAX_FONT_PAGES) continue
      if (!(await quiet())) break
      await page.getOperatorList()
    }
    await Promise.all(
      unknown.map(async (font) => {
        asked.add(font)
        const name = await Promise.race([fontName(page.commonObjs, font), wait(FONT_MS)])
        if (name && BOLD.test(name)) bold.add(font)
      })
    )
    // Lets go of the pictures that came with the fonts, unless the page is being drawn.
    if (open) page.cleanup()
  }
  return bold
}

function fontName(
  objects: { get: (id: string, callback: (font: { name?: string }) => void) => unknown },
  id: string
): Promise<string | undefined> {
  return new Promise((resolve) => objects.get(id, (font) => resolve(font?.name)))
}

/** How far down the page as shown a point of it is, from 0 to 1. */
export async function topOnPage(
  doc: PDFDocumentProxy,
  number: number,
  point: PagePoint,
  boxOf?: BoxOf
): Promise<number> {
  const [page, box] = await Promise.all([doc.getPage(number), boxOf?.(number)])
  return destinationTop(point, pageViewport(page, 1, box))
}
