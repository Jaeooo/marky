import { readFile } from 'fs/promises'
import { inReadingOrder } from '../shared/reading-order'
import { convertToText } from './convert'
import { asMarkdown, CONVERT_EXT } from './document-links'
import { htmlText } from './html-text'
import { readText } from './text-file'

// Reads documents without a window: also runs in convert-worker.ts, so nothing here
// may need the app.

/** The text of each PDF page, from the first until `limit` characters are read. */
export async function pdfPages(
  path: string,
  password?: string,
  limit = Infinity
): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // In a utility process PDF.js finds no worker by itself. Given its code, it runs it here.
  // @ts-expect-error: comes without types
  const worker: object = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  Object.assign(globalThis, { pdfjsWorker: worker })
  const data = new Uint8Array(await readFile(path))
  const doc = await pdfjs.getDocument({ data, password, isEvalSupported: false }).promise
  try {
    const pages: string[] = []
    let read = 0
    for (let i = 1; i <= doc.numPages && read < limit; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const text = inReadingOrder(content.items)
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
        .join('')
      page.cleanup()
      pages.push(text)
      read += text.length
    }
    return pages
  } finally {
    await doc.destroy()
  }
}

/** Most characters of a document a model is sent in one prompt (about 100k tokens). */
export const DOCUMENT_TEXT_LIMIT = 300_000

/** A PDF's or an HTML page's text for a prompt; each PDF page is marked, so answers can cite it. */
export async function promptText(path: string, password?: string): Promise<string> {
  if (!/\.pdf$/i.test(path)) return htmlText(await readText(path))
  const pages = await pdfPages(path, password, DOCUMENT_TEXT_LIMIT)
  return pages.map((text, index) => `\n[Page ${index + 1}]\n${text}`).join('')
}

/** What a search looks through: the pages of a PDF, or the whole of any other document. */
export async function documentPages(path: string, password?: string): Promise<string[]> {
  let pages: string[]
  if (/\.pdf$/i.test(path)) pages = await pdfPages(path, password)
  else if (CONVERT_EXT.test(path)) pages = [await convertToText(path, password)]
  else if (/\.html?$/i.test(path)) pages = [htmlText(await readText(path))]
  // A notebook's pictures are text in its file, but not to a reader.
  else pages = [asMarkdown(path, await readText(path)).replace(/!\[\]\(data:[^)]*\)/g, '')]
  // One line: a phrase is found across a line end too.
  return pages.map((text) => text.replace(/\s+/g, ' ').trim())
}
