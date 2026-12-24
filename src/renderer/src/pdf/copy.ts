import type { PDFPageProxy, TextLayer } from 'pdfjs-dist'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { cleanText, type CopiedPage, type PdfText } from './clean-copy'

interface PageText {
  page: PDFPageProxy
  pieces: HTMLElement[]
  items: PdfText[]
  fixedFonts: Set<string>
}

/** What a page's text elements came from: they alone do not say where a paragraph ends. */
const pageTexts = new WeakMap<Element, PageText>()

/** `items` as given to the text layer, once it is drawn into `root`. */
export function rememberText(
  root: Element,
  page: PDFPageProxy,
  layer: TextLayer,
  { items, styles }: TextContent
): void {
  pageTexts.set(root, {
    page,
    pieces: layer.textDivs as HTMLElement[],
    items: items.filter((item): item is typeof item & PdfText => 'str' in item),
    fixedFonts: new Set(
      Object.keys(styles).filter((font) => styles[font].fontFamily === 'monospace')
    )
  })
}

/**
 * pdf.js leaves out the spaces and hidden hyphens at line ends; what it drew the page from has
 * them. That list is not part of its API, and asking for it again takes as long as a drawing.
 */
function drawnText(page: PDFPageProxy): string {
  let text = ''
  for (const { operatorList } of page._intentStates?.values() ?? []) {
    // Text is drawn from lists of glyphs.
    for (const args of operatorList?.argsArray ?? [])
      if (Array.isArray(args?.[0])) for (const glyph of args[0]) text += glyph?.unicode ?? ''
    if (text) break
  }
  return text
}

/** The selected text of a PDF in whole paragraphs; undefined when none of it is selected. */
export function cleanSelection(): string | undefined {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const { startContainer, startOffset, endContainer, endOffset } = range
  const common = range.commonAncestorContainer
  if (!(common instanceof Element ? common : common.parentElement)?.closest('article')) return
  const pages: CopiedPage[] = []
  for (const layer of document.querySelectorAll('.pdf-text-layer')) {
    const text = pageTexts.get(layer)
    if (!text || !range.intersectsNode(layer)) continue
    const { page, pieces, items, fixedFonts } = text
    const first = pieces.findIndex((piece) => range.intersectsNode(piece))
    if (first < 0) continue
    const last = pieces.findLastIndex((piece) => range.intersectsNode(piece))
    const start = pieces[first].firstChild === startContainer ? startOffset : 0
    const end = pieces[last].firstChild === endContainer ? endOffset : items[last].str.length
    pages.push({
      items,
      fixedFonts,
      drawn: drawnText(page),
      from: [first, start],
      to: [last, end]
    })
  }
  return cleanText(pages) || undefined
}

/** Copies whole paragraphs from a PDF, by key or by menu. */
export function copyClean(): () => void {
  const copy = (event: ClipboardEvent): void => {
    if (event.target instanceof Element && event.target.closest('input, textarea')) return
    const text = cleanSelection()
    if (!text || !event.clipboardData) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }
  document.addEventListener('copy', copy)
  return () => document.removeEventListener('copy', copy)
}
