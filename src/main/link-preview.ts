import { stat } from 'fs/promises'
import { pathToFileURL } from 'url'
import {
  asMarkdown,
  CODE_EXTENSIONS,
  MARKDOWN_EXTENSIONS,
  resolveDocumentLink
} from './document-links'
import { readText } from './text-file'

const MAX_FILE_BYTES = 512 * 1024
/** Finding a heading takes the whole text through the Markdown parser: up to about 0.5 s for this. */
const MAX_WHOLE = 60_000
/** What a card shows of a file from its beginning, in characters. */
const BEGINNING = 20_000
const TEXT_EXTENSIONS = new Set([...MARKDOWN_EXTENSIONS, ...Object.keys(CODE_EXTENSIONS)])

/**
 * The text, as Markdown, of the file a link in the document `path` leads to: all of it when
 * the link names a heading, else its beginning. Null for anything but a small Markdown or
 * text file.
 */
export async function linkPreview(path: string, href: string): Promise<string | null> {
  const link = resolveDocumentLink(path, href)
  if (link?.kind !== 'document') return null
  const extension = /\.([^.]+)$/.exec(link.path)?.[1].toLowerCase() ?? ''
  if (!TEXT_EXTENSIONS.has(extension)) return null
  // Resting the mouse on file://server/share/a.md must not make Windows sign in there.
  if (new URL(link.url).host !== pathToFileURL(path).host) return null
  try {
    const file = await stat(link.path)
    if (!file.isFile() || file.size > MAX_FILE_BYTES) return null
    const text = await readText(link.path)
    const whole = link.hash && MARKDOWN_EXTENSIONS.includes(extension)
    if (whole && text.length > MAX_WHOLE) return null
    return asMarkdown(link.path, whole ? text : text.slice(0, BEGINNING))
  } catch {
    return null // Missing or unreadable: no card.
  }
}
