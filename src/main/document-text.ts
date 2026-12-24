import { readFile } from 'fs/promises'
import { app } from 'electron'
import { convertedPage } from './convert-cache'
import { inReadingOrder } from '../shared/reading-order'
import { CONVERT_EXT, MEDIA_EXT } from './document-links'
import { PDF_EXT } from './docs'
import { pdfPasswords } from './pdf-file'
import { readText } from './text-file'

/** Most characters of a document a model is sent in one prompt (about 100k tokens). */
export const DOCUMENT_TEXT_LIMIT = 300_000

const HTML = /\.(html?|xhtml)$/i

/** Visible text of an HTML page: tags, scripts and styles removed, entities left as written. */
export function htmlText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
}

async function pdfText(path: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(await readFile(path))
  const doc = await pdfjs.getDocument({
    data,
    password: pdfPasswords.get(path),
    isEvalSupported: false
  }).promise
  try {
    let out = ''
    for (let i = 1; i <= doc.numPages && out.length < DOCUMENT_TEXT_LIMIT; i++) {
      const content = await (await doc.getPage(i)).getTextContent()
      const line = inReadingOrder(content.items).map((item) =>
        'str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''
      )
      out += `\n[Page ${i}]\n${line.join('')}`
    }
    return out
  } finally {
    await doc.destroy()
  }
}

/**
 * The document's text for a prompt, cut at DOCUMENT_TEXT_LIMIT. PDFs mark each page as
 * "[Page N]" so answers can cite pages. Null for images, audio and video.
 */
export async function documentText(path: string): Promise<string | null> {
  if (MEDIA_EXT.test(path)) return null
  let text: string
  if (PDF_EXT.test(path)) text = await pdfText(path)
  else if (CONVERT_EXT.test(path))
    text = htmlText(await readFile(await convertedPage(path, app.getPath('temp')), 'utf8'))
  else if (HTML.test(path)) text = htmlText(await readText(path))
  // Markdown, plain text and source files.
  else text = await readText(path)
  return text.length > DOCUMENT_TEXT_LIMIT
    ? `${text.slice(0, DOCUMENT_TEXT_LIMIT)}\n[The rest of the document was cut off.]`
    : text
}
