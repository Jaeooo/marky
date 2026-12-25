import { session, WebContentsView, type Session } from 'electron'
import { writeFile } from 'fs/promises'
import { basename, join } from 'path'
import type { SlidesPage } from '../shared/page'
import { LOCKED, pageFolder, sheetsPage } from './convert'
import { OLD_SLIDES_LOCKED } from './words'

const ORIGIN = 'https://slides.invalid'
const TIME_LIMIT = 60_000

/** The files being drawn. A page is given its own file, and reaches nothing else. */
const files = new Map<string, Buffer<ArrayBuffer>>()
let next = 0
let drawing: Session | undefined

function slidesSession(): Session {
  if (drawing) return drawing
  // Not kept on disk, like the pages of the viewer.
  drawing = session.fromPartition('slides')
  drawing.webRequest.onBeforeRequest((details, callback) => {
    callback({
      cancel: !details.url.startsWith(`${ORIGIN}/`) && !/^(blob|data):/.test(details.url)
    })
  })
  drawing.protocol.handle('https', async ({ url }) => {
    const [, id, file] = new URL(url).pathname.split('/')
    const data = files.get(id)
    if (!data) return new Response(null, { status: 404 })
    if (file) return new Response(data)
    return new Response('<!doctype html><html><body></body></html>', {
      headers: {
        'content-type': 'text/html',
        // What a file puts in the page cannot run: only the script that main starts does.
        'content-security-policy':
          "default-src 'none'; connect-src 'self' blob: data:; img-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"
      }
    })
  })
  return drawing
}

/**
 * Makes one page of a PowerPoint file, and returns the page's path. Only a browser can lay the
 * text out, so a page that is on no window draws the slides.
 */
export async function drawSlides(
  path: string,
  data: Buffer<ArrayBuffer>,
  tempDir: string,
  password?: string
): Promise<string> {
  const { default: script } = await import('../renderer/src/html/slides-script?script')
  const id = String(++next)
  files.set(id, data)
  const view = new WebContentsView({
    webPreferences: { session: slidesSession(), sandbox: true, backgroundThrottling: false }
  })
  const contents = view.webContents
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Drawing the slides took too long')), TIME_LIMIT)
      contents.once('render-process-gone', (_event, { reason }) =>
        reject(new Error(`Drawing the slides stopped (${reason})`))
      )
    })
    const draw = async (): Promise<SlidesPage> => {
      await contents.loadURL(`${ORIGIN}/${id}`)
      const drawn: SlidesPage | string = await contents.executeJavaScript(
        `${script}\n;muniSlides('/${id}/file', ${JSON.stringify(password)})`
      )
      if (typeof drawn !== 'string') return drawn
      throw new Error(OLD_SLIDES_LOCKED.test(drawn) ? LOCKED : drawn)
    }
    const { html, pictures, titles, ...size } = await Promise.race([draw(), stopped])
    const dir = await pageFolder(tempDir)
    await Promise.all(pictures.map(({ name, data }) => writeFile(join(dir, basename(name)), data)))
    const target = join(dir, 'index.html')
    await writeFile(
      target,
      sheetsPage(
        path,
        html,
        size,
        titles.map((title, at) => [title || String(at + 1), 1, at, ''])
      )
    )
    return target
  } finally {
    clearTimeout(timer)
    files.delete(id)
    contents.close()
  }
}
