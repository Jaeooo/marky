import type { PptShape } from '@file-viewer/ppt'
import { escapeHtml } from './html-text'
import { isOldContainer, LOCKED, spaced } from './convert'
import { rtfHtml } from './rtf'
import { decodeText } from './text-file'

// Word's old files, OpenDocument texts and RTF. Their text has colours of its own, made for white
// paper, so their page is white in a dark theme too.

const STYLE = `
:root { color-scheme: light; background: #fff; color: #000; }
body { margin: 0 auto; max-width: 52rem; padding: 40px 48px 80px; font: 15px/1.5 'Segoe UI', -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; }
img { max-width: 100%; }
@page { margin: 16mm; }
@media print { body { max-width: none; padding: 0; } }
`
const RTF_STYLE = `
p, h1, h2, h3, h4, h5, h6 { margin: 0; font-size: inherit; font-weight: inherit; white-space: pre-wrap; tab-size: 36pt; }
table { border-collapse: collapse; }
td { padding: 0 5px; vertical-align: top; }
td.line { border: 1px solid #999; }
.note { display: flex; gap: 4px; }
`

/** Nothing in such a page runs or loads: its pictures are in it, and linked ones stay away. */
const paper = (title: string, body: string, css = ''): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${escapeHtml(title)}</title><style>${css}${STYLE}</style></head><body>${body}</body></html>`

/** The styles and the body of a whole page, on paper. */
function onPaper(title: string, html: string): string {
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(([, text]) => text)
  const body = /<body\b[^>]*>([\s\S]*?)(?:<\/body>|$)/i.exec(html)?.[1] ?? html
  return paper(title, body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ''), css.join('\n'))
}

/**
 * The page of a file that is no DOCX, whatever its name says: programs save RTF and HTML as .doc.
 */
export async function wordsPage(path: string, data: Buffer): Promise<string> {
  const start = data.toString('latin1', 0, 512).replace(/^(\xef\xbb\xbf|\xff\xfe)?\s*/, '')
  if (start.startsWith('{\\rt')) return paper(path, rtfHtml(data), RTF_STYLE)
  if (/^<(!doctype html|html|head|meta|body|\?xml)/i.test(start.replace(/\0/g, '')))
    return onPaper(path, decodeText(data))
  if (isOldContainer(data)) {
    const { Ream } = await import('reamkit')
    const html = Buffer.from(await Ream.parse(new Uint8Array(data)).convert('html')).toString()
    // Word draws no line wider than 6 points: a wider one is a wrong number, and hides the text.
    const drawn = html.replace(/border-\w+:(\d+(?:\.\d+)?)pt [^;"]*;?/g, (line, width) =>
      Number(width) > 6 ? '' : line
    )
    return onPaper(path, spaced(drawn))
  }
  throw new Error('Unknown kind of text document')
}

/**
 * What the library for OpenDocument gets wrong: it puts comments in the text, writes a date as
 * 2026-12-25T00:00:00 where the document has words for it, and leaves out the bold and italic
 * that a style has for East Asian letters alone.
 */
const readable = (xml: string): string =>
  xml
    .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, '')
    .replace(/<\/?text:(?:date|time)\b[^>]*>/g, '')
    .replace(/<style:text-properties\b[^>]*>/g, (style) =>
      ['font-weight', 'font-style'].reduce((tag, name) => {
        const [, value] = new RegExp(`\\sstyle:${name}-asian="([^"]*)"`).exec(tag) ?? []
        return !value || tag.includes(` fo:${name}=`)
          ? tag
          : tag.replace('<style:text-properties', `$& fo:${name}="${value}"`)
      }, style)
    )

/** The page of an OpenDocument text. */
export async function odtPage(path: string, data: Buffer): Promise<string> {
  const { odtToHtml } = await import('odf-kit/odt/to-html')
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(data)
  for (const name of ['content.xml', 'styles.xml']) {
    const xml = await zip.file(name)?.async('string')
    if (xml) zip.file(name, readable(xml))
  }
  data = await zip.generateAsync({ type: 'nodebuffer' })
  return paper(path, spaced(odtToHtml(new Uint8Array(data), { fragment: true })))
}

/** What the reader of old PowerPoint files says when a password is missing or wrong. */
export const OLD_SLIDES_LOCKED = /^(ENCRYPTED_PPT|PASSWORD_INVALID)/

/** A table is a group with a shape for each cell. */
const shapeText = ({ text, children = [] }: PptShape): string =>
  [text?.sourceText, ...children.map(shapeText)].filter(Boolean).join('\n')

/** The words on the slides of an old PowerPoint file. */
export async function pptText(data: Buffer, password?: string): Promise<string> {
  const { parsePpt } = await import('@file-viewer/ppt/parser')
  // As in slides-script.ts.
  const limits = { maxStreamBytes: Number.MAX_SAFE_INTEGER }
  const parsed = (): ReturnType<typeof parsePpt> => {
    try {
      return parsePpt(data, { password, limits })
    } catch (error) {
      const { code = '' } = error as { code?: string }
      throw OLD_SLIDES_LOCKED.test(code) ? new Error(LOCKED) : error
    }
  }
  return parsed()
    .slides.map(({ shapes }) => shapes.map(shapeText).filter(Boolean).join('\n'))
    .join('\n\n')
}
