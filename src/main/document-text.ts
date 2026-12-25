import { readFile } from 'fs/promises'
import { app } from 'electron'
import { convertedPage } from './convert-cache'
import { CONVERT_EXT, TEXTLESS_EXT } from './document-links'
import { PDF_EXT } from './docs'
import { pdfPages } from './document-pages'
import { htmlText } from './html-text'
import { filePasswords } from './pdf-file'
import { readText } from './text-file'

/** Most characters of a document a model is sent in one prompt (about 100k tokens). */
export const DOCUMENT_TEXT_LIMIT = 300_000

const HTML = /\.(html?|xhtml)$/i

async function pdfText(path: string): Promise<string> {
  const pages = await pdfPages(path, filePasswords.get(path), DOCUMENT_TEXT_LIMIT)
  return pages.map((text, index) => `\n[Page ${index + 1}]\n${text}`).join('')
}

/**
 * The document's text for a prompt, cut at DOCUMENT_TEXT_LIMIT. PDFs mark each page as
 * "[Page N]" so answers can cite pages. Null for images, audio and video.
 */
export async function documentText(path: string): Promise<string | null> {
  if (TEXTLESS_EXT.test(path)) return null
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
