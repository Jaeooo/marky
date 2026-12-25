import { app } from 'electron'
import { convertedPage } from './convert-cache'
import { CONVERT_EXT, TEXTLESS_EXT } from './document-links'
import { PDF_EXT } from './docs'
import { DOCUMENT_TEXT_LIMIT, promptText } from './document-pages'
import { filePasswords } from './pdf-file'
import { readText } from './text-file'

const HTML = /\.(html?|xhtml)$/i

/**
 * The document's text for a prompt, cut at DOCUMENT_TEXT_LIMIT. PDFs mark each page as
 * "[Page N]" so answers can cite pages. Null for images, audio and video.
 */
export async function documentText(path: string): Promise<string | null> {
  if (TEXTLESS_EXT.test(path)) return null
  let text: string
  if (PDF_EXT.test(path)) text = await promptText(path, filePasswords.get(path))
  else if (CONVERT_EXT.test(path))
    text = await promptText(await convertedPage(path, app.getPath('temp')))
  else if (HTML.test(path)) text = await promptText(path)
  // Markdown, plain text and source files.
  else text = await readText(path)
  return text.length > DOCUMENT_TEXT_LIMIT
    ? `${text.slice(0, DOCUMENT_TEXT_LIMIT)}\n[The rest of the document was cut off.]`
    : text
}
