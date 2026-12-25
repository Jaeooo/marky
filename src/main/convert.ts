import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { dirname, join, posix } from 'path'
import type JSZip from 'jszip'
import { decodeEntities, escapeHtml, htmlText } from './html-text'

/** Office and e-book files, converted to a static HTML page for the sandboxed HTML viewer. */
export const CONVERT_EXTENSIONS = [
  'docx',
  'docm',
  'doc',
  'odt',
  'rtf',
  'pptx',
  'pptm',
  'ppsx',
  'ppsm',
  'ppt',
  'pps',
  'hwp',
  'hwpx',
  'xlsx',
  'xls',
  'xlsm',
  'ods',
  'csv',
  'tsv',
  'epub',
  'tif',
  'tiff'
]

/** PowerPoint files: as slides or as a show, and either with macros, which never run. */
export const SLIDES_EXT = /\.pp[ts][xm]?$/i

/** Texts: of Word, old and new, OpenDocument and RTF. */
const WORDS_EXT = /\.(doc[xm]?|odt|rtf)$/i

/** Photos of phones: they get the image viewer, but Chromium cannot draw them. */
export const HEIC_EXT = /\.hei[cf]$/i

/** The message of an error about a file that needs a password, or another one. */
export const LOCKED = 'locked'

const STYLE = `
:root { color-scheme: light dark; background: Canvas; color: CanvasText; }
body { margin: 0 auto; max-width: 52rem; padding: 40px 48px 80px; font: 15px/1.7 'Segoe UI', -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; }
body.wide { max-width: none; padding: 24px; }
img { max-width: 100%; height: auto; }
table { border-collapse: collapse; font-size: 13px; line-height: 1.4; }
td, th { border: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding: 4px 8px; vertical-align: top; white-space: pre-wrap; }
h2.sheet { font-size: 13px; font-weight: 600; opacity: .6; margin: 32px 0 8px; }
h2.sheet:first-child { margin-top: 0; }
section.chapter + section.chapter { margin-top: 48px; }
@page { margin: 16mm; }
@media print { :root { color-scheme: light; } body, body.wide { max-width: none; padding: 0; } }
`

/** White space after each block, so that words of two paragraphs or cells stay apart in a highlight. */
export const spaced = (html: string): string => html.replace(/<\/(?:p|h[1-6]|li|t[dhr])>/g, '$&\n')

function page(title: string, body: string, head = '', wide = false): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${head}<style>${STYLE}</style></head><body${wide ? ' class="wide"' : ''}>${body}</body></html>`
}

/**
 * A page of sheets that are laid out already, such as slides. They keep their own white paper in
 * a dark theme, and print one to a page.
 */
export function sheetsPage(
  title: string,
  body: string,
  size: { width: number; height: number },
  outline: OutlineEntry[]
): string {
  const [width, height] = [Math.ceil(size.width), Math.ceil(size.height)]
  // A sheet has a fixed size, so it is made smaller in steps to fit a narrower window.
  let fit = ''
  for (let room = width + 40; room > 320; room -= 40)
    fit += `@media screen and (max-width: ${room}px) { .sheet { zoom: ${((room - 80) / width).toFixed(3)}; } }\n`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${outlineMeta(outline)}<style>
:root { color-scheme: light dark; background: color-mix(in srgb, CanvasText 8%, Canvas); }
body { margin: 0; padding: 20px 0; }
.sheet { width: ${width}px; height: ${height}px; margin: 0 auto 20px; overflow: hidden; color-scheme: light; background: #fff; color: #000; box-shadow: 0 1px 4px rgb(0 0 0 / .25); }
${fit}.sheet > svg, .sheet > img { display: block; }
.sheet > img { width: 100%; height: 100%; }
@page { size: ${width}px ${height}px; margin: 0; }
@media print {
  :root { background: none; }
  body { padding: 0; }
  .sheet { margin: 0; box-shadow: none; break-inside: avoid; print-color-adjust: exact; }
  .sheet + .sheet { break-before: page; }
}
</style></head><body>${body}</body></html>`
}

/** Read by the script in the page: renderer/src/html/page-script.ts. */
const outlineMeta = (entries: OutlineEntry[]): string =>
  `<meta name="muni-outline" content="${escapeHtml(JSON.stringify(entries))}">`

async function words(path: string, password?: string): Promise<string> {
  const data = await readUnlocked(path, password)
  if (/\.odt$/i.test(path)) return (await import('./words')).odtPage(path, data)
  if (data.toString('latin1', 0, 2) !== 'PK') return (await import('./words')).wordsPage(path, data)
  const mammoth = await import('mammoth')
  // Its build for browsers asks for the same bytes by another name.
  const file = { buffer: data, arrayBuffer: data }
  const { value } = await mammoth.convertToHtml(file)
  return page(path, spaced(value))
}

async function sheets(path: string, password?: string): Promise<string> {
  const XLSX = await import('xlsx')
  const data = await readUnlocked(path, password)
  // XLSX takes a text table for Latin; a workbook that is only named like one is still a workbook.
  const text = /\.[ct]sv$/i.test(path) && !/^(PK|\xd0\xcf)/.test(data.toString('latin1', 0, 2))
  const book = text
    ? XLSX.read((await import('./text-file')).decodeText(data), { type: 'string', dense: true })
    : XLSX.read(data, { type: 'buffer', dense: true })
  const single = book.SheetNames.length === 1
  const body = book.SheetNames.map(
    (name) =>
      (single ? '' : `<h2 class="sheet">${escapeHtml(name)}</h2>`) +
      XLSX.utils.sheet_to_html(book.Sheets[name], { header: '', footer: '' })
  ).join('')
  return page(path, spaced(body), '', true)
}

interface Book {
  zip: JSZip
  /** The files of the chapters, in reading order. */
  spine: string[]
  /** Its table of contents: the navigation document of EPUB 3, or the NCX file before that. */
  contents: string | undefined
  text: (name: string) => Promise<string>
}

async function openBook(path: string): Promise<Book> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(await readFile(path))
  const text = (name: string): Promise<string> =>
    zip.file(name)?.async('string') ?? Promise.reject(new Error(`Missing ${name}`))
  const opfPath = /full-path="([^"]+)"/.exec(await text('META-INF/container.xml'))?.[1]
  if (!opfPath) throw new Error('Not an EPUB')
  const opf = await text(opfPath)
  const items = new Map<string, string>()
  let nav: string | undefined
  let ncx: string | undefined
  for (const tag of opf.match(/<item\b[^>]*>/g) ?? []) {
    const id = /\bid="([^"]+)"/.exec(tag)?.[1]
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1]
    if (!id || !href) continue
    const name = posix.join(posix.dirname(opfPath), decodeURIComponent(href))
    items.set(id, name)
    if (/\bproperties="[^"]*\bnav\b/.test(tag)) nav = name
    if (/\bmedia-type="application\/x-dtbncx\+xml"/.test(tag)) ncx = name
  }
  const spine = [...opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/g)]
    .map((m) => items.get(m[1]))
    .filter((p): p is string => Boolean(p))
  if (!spine.length) throw new Error('Empty EPUB')
  return { zip, spine, contents: nav ?? ncx, text }
}

/** `chapter`: its place in the spine, or -1 for an entry that leads nowhere. */
export type OutlineEntry = [text: string, level: number, chapter: number, fragment: string]

/** Where a link in one of the book's files leads: a chapter, or -1, and a place in it. */
function placeInBook(
  spine: string[],
  from: string,
  href: string
): [chapter: number, place: string] {
  const [, file, fragment = ''] = /^([^#]*)#?(.*)$/.exec(decodeEntities(href)) ?? []
  try {
    const name = file ? posix.join(posix.dirname(from), decodeURIComponent(file)) : from
    return [spine.indexOf(name), decodeURIComponent(fragment)]
  } catch {
    return [-1, '']
  }
}

const LINKS = /<(\/?)ol\b[^>]*>|<(a|span)\b([^>]*)>([\s\S]*?)<\/\2>/gi
const POINTS =
  /<(\/?)navPoint\b[^>]*>|<text\b[^>]*>([\s\S]*?)<\/text>|<content\b[^>]*\bsrc="([^"]*)"/gi

const NOWHERE: [number, string] = [-1, '']

/** The book's own table of contents. */
async function bookOutline({ contents, spine, text }: Book): Promise<OutlineEntry[]> {
  if (!contents) return []
  const source = await text(contents)
  const entries: OutlineEntry[] = []
  const add = (title: string, level: number, href = ''): void => {
    const words = htmlText(title).replace(/\s+/g, ' ')
    if (words)
      entries.push([words, level, ...(href ? placeInBook(spine, contents, href) : NOWHERE)])
  }
  let level = 0
  if (/\.ncx$/i.test(contents)) {
    let title = ''
    for (const [, close, words, href] of source.matchAll(POINTS))
      if (words !== undefined) title = words
      else if (href === undefined) level += close ? -1 : 1
      // Outside every point it names the book itself.
      else if (level > 0) add(title, level, href)
  } else {
    const list = /<nav\b[^>]*\btoc\b[^>]*>([\s\S]*?)<\/nav>/i.exec(source)?.[1] ?? ''
    for (const [, close, kind, attributes, words] of list.matchAll(LINKS))
      if (kind) add(words, level, /\bhref="([^"]*)"/.exec(attributes)?.[1])
      else level += close ? -1 : 1
  }
  // Without one entry that leads somewhere, the headings of the text do better.
  return entries.some(([, , chapter]) => chapter >= 0) ? entries : []
}

const bodyOf = (xhtml: string): string => /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(xhtml)?.[1] ?? ''

/**
 * Points the links between chapters into the one page. The script in the page follows them: an id
 * can be in several chapters, so no link of the browser's own could name the right one.
 */
const linkedInPage = (body: string, spine: string[], name: string): string =>
  body.replace(/(<a\b[^>]*?\shref=)(?:"([^"]*)"|'([^']*)')/gi, (link, start, double, single) => {
    const [chapter, place] = placeInBook(spine, name, double ?? single)
    return chapter < 0 ? link : `${start}"#muni-chapter-${chapter}:${encodeURIComponent(place)}"`
  })

/** Writes the book's files next to one page holding every spine chapter in order. */
async function epub(path: string, dir: string): Promise<{ target: string; html: string }> {
  const book = await openBook(path)
  const { zip, spine, text } = book

  // Extract everything (images, fonts, CSS) so relative links resolve on disk.
  await Promise.all(
    Object.values(zip.files)
      // Zip-slip: no parent segments, and no backslashes Windows would treat as separators.
      .filter(
        (entry) => !entry.dir && !entry.name.includes('\\') && !entry.name.split('/').includes('..')
      )
      .map(async (entry) => {
        const target = join(dir, ...entry.name.split('/'))
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, await entry.async('nodebuffer'))
      })
  )

  // shortcut: chapters are inlined into a page in the first chapter's folder, so
  // relative links only resolve when every chapter shares that folder (the usual layout).
  const base = posix.dirname(spine[0])
  let head = ''
  const chapters = await Promise.all(
    spine.map(async (name, index) => {
      const xhtml = await text(name)
      if (index === 0) head = (xhtml.match(/<link\b[^>]*stylesheet[^>]*>/gi) ?? []).join('')
      return `<section class="chapter" id="muni-chapter-${index}">${linkedInPage(bodyOf(xhtml), spine, name)}</section>`
    })
  )
  head += outlineMeta(await bookOutline(book).catch(() => []))
  return {
    target: join(dir, ...base.split('/').filter(Boolean), '.marky-book.html'),
    html: page(path, chapters.join(''), head)
  }
}

/** Office files with a password, and all the old ones, begin like this; the newer are zips. */
export const isOldContainer = (data: Buffer): boolean =>
  data.subarray(0, 4).toString('hex') === 'd0cf11e0'

/** An old Office file names its parts in letters of two bytes. */
export const isOldSlides = (data: Buffer): boolean =>
  isOldContainer(data) && data.includes(Buffer.from('PowerPoint Document', 'utf16le'))

/** The bytes of an Office file, without the password that protects them. */
export async function readUnlocked(path: string, password?: string): Promise<Buffer> {
  const data = await readFile(path)
  if (/\.od[st]$/i.test(path)) return (await import('./odf-password')).unlockOdf(data, password)
  // An old PowerPoint file is unlocked by what reads it.
  if (!isOldContainer(data) || (SLIDES_EXT.test(path) && isOldSlides(data))) return data
  const { decrypt, isEncrypted } = await import('officecrypto-tool')
  if (!isEncrypted(data)) return data
  try {
    // Excel's own password: it opens such a workbook without asking, and so does Muni.
    return await decrypt(data, { password: password ?? 'VelvetSweatshop' })
  } catch (error) {
    throw /password is incorrect/i.test(String(error)) ? new Error(LOCKED) : error
  }
}

/** A new folder for one converted page. */
export async function pageFolder(tempDir: string): Promise<string> {
  const root = join(tempDir, 'marky-preview')
  await mkdir(root, { recursive: true })
  return mkdtemp(join(root, 'doc-'))
}

/**
 * Converts a file to an HTML page on disk, or a HEIC photo to a picture, and returns its path.
 * Slides: see slides.ts.
 */
export async function convertToHtml(
  path: string,
  tempDir: string,
  password?: string
): Promise<string> {
  const dir = await pageFolder(tempDir)
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase()
  if (HEIC_EXT.test(path)) {
    const photo = join(dir, 'photo.png')
    await writeFile(photo, await (await import('./pictures')).heicPicture(await readFile(path)))
    return photo
  }
  let target = join(dir, 'index.html')
  let html: string
  if (WORDS_EXT.test(path)) html = await words(path, password)
  else if (ext === 'epub') ({ target, html } = await epub(path, dir))
  else if (/^hwpx?$/.test(ext ?? '')) html = await (await import('./hwp')).hwpPage(path, password)
  else if (/^tiff?$/.test(ext ?? ''))
    html = await (await import('./pictures')).tiffPage(path, await readFile(path), dir)
  else html = await sheets(path, password)
  await writeFile(target, html)
  return target
}

/** Each paragraph of the slides, and of the diagrams on them. */
async function slidesText(data: Buffer): Promise<string> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(data)
  const text = async (name: string): Promise<string> =>
    (await zip.file(name)?.async('string')) ?? ''
  /** The files that this one names, by the id it uses for them. */
  const named = async (file: string): Promise<Map<string, string>> => {
    const { dir, base } = posix.parse(file)
    const tags = (await text(`${dir}/_rels/${base}.rels`)).match(/<Relationship\b[^>]*>/g) ?? []
    return new Map(
      tags.map((tag) => {
        const target = decodeEntities(/\bTarget="([^"]*)"/.exec(tag)?.[1] ?? '')
        return [
          /\bId="([^"]*)"/.exec(tag)?.[1] ?? '',
          target.startsWith('/') ? target.slice(1) : posix.join(dir, target)
        ]
      })
    )
  }
  const deck = 'ppt/presentation.xml'
  const files = await named(deck)
  const slides = [...(await text(deck)).matchAll(/<p:sldId\b[^>]*\br:id="([^"]*)"/g)].map(
    ([, id]) => files.get(id) ?? ''
  )
  const pages = await Promise.all(
    slides.map(async (slide) => {
      const diagrams = [...(await named(slide)).values()].filter((name) =>
        /diagrams\/data[^/]*\.xml$/.test(name)
      )
      const sources = await Promise.all([slide, ...diagrams].map(text))
      return sources
        .flatMap((xml) => xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [])
        .map((words) => htmlText(words.replace(/<a:(br|tab)\b[^>]*>/g, ' ')))
        .filter(Boolean)
        .join('\n')
    })
  )
  return pages.join('\n\n')
}

/** The file's text alone: nothing is written to disk. */
export async function convertToText(path: string, password?: string): Promise<string> {
  if (SLIDES_EXT.test(path)) {
    const data = await readUnlocked(path, password)
    return isOldSlides(data) ? (await import('./words')).pptText(data, password) : slidesText(data)
  }
  if (/\.hwpx?$/i.test(path)) return (await import('./hwp')).hwpText(path, password)
  if (WORDS_EXT.test(path)) return htmlText(await words(path, password))
  if (!/\.epub$/i.test(path)) return htmlText(await sheets(path, password))
  const { spine, text } = await openBook(path)
  const chapters = await Promise.all(spine.map(text))
  return chapters.map((xhtml) => htmlText(bodyOf(xhtml))).join('\n\n')
}

/** Removes every converted page; called on quit. */
export function clearConverted(tempDir: string): Promise<void> {
  return rm(join(tempDir, 'marky-preview'), { recursive: true, force: true })
}
