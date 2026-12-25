// The document's page converts Office files, e-books and pictures for the app: only a browser can
// draw slides, and the libraries for the others are here too. The app keeps the files.
import type { Job } from '../main/convert-worker'
import { LOCKED, sheetsPage } from '../main/convert'
import { OLD_SLIDES_LOCKED } from '../main/words'
import type { SlidesPage } from '../shared/page'
import type { Result } from './convert-worker'

const DRAWING_LIMIT = 60_000

function inWorker(job: Job, file: Uint8Array): Promise<Result> {
  const worker = new Worker(new URL('./convert-worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Result>((resolve) => {
    worker.onmessage = ({ data }) => resolve(data)
    worker.onerror = (event) => resolve({ error: event.message || 'Conversion stopped' })
    worker.postMessage({ job, file })
  }).finally(() => worker.terminate())
}

function draw(file: Uint8Array, password?: string): Promise<SlidesPage | string> {
  const frame = document.createElement('iframe')
  // Scripts, but not the app's origin.
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  // It has a size, so that the browser lays it out.
  frame.style.cssText =
    'position:fixed;left:0;top:0;width:1280px;height:800px;visibility:hidden;pointer-events:none;border:0;z-index:-1'
  frame.src = '/slides.html'
  let listener: ((event: MessageEvent) => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  return new Promise<SlidesPage | string>((resolve) => {
    timer = setTimeout(() => resolve('Drawing the slides took too long'), DRAWING_LIMIT)
    listener = ({ source, data }) => {
      if (source !== frame.contentWindow) return
      if (data === 'ready') frame.contentWindow?.postMessage({ file, password }, '*')
      else resolve(data)
    }
    addEventListener('message', listener)
    document.body.append(frame)
  }).finally(() => {
    clearTimeout(timer)
    if (listener) removeEventListener('message', listener)
    frame.remove()
  })
}

/** As src/main/slides.ts does with a page of its own. */
async function slides(path: string, file: Uint8Array, password?: string): Promise<Result> {
  const drawn = await draw(file, password)
  if (typeof drawn === 'string') return { error: OLD_SLIDES_LOCKED.test(drawn) ? LOCKED : drawn }
  const { html, pictures, titles, ...size } = drawn
  const outline = titles.map((title, at): [string, number, number, string] => [
    title || String(at + 1),
    1,
    at,
    ''
  ])
  const page = new TextEncoder().encode(sheetsPage(path, html, size, outline))
  return {
    target: 'index.html',
    files: [...pictures, { name: 'index.html', data: page }]
  }
}

export async function convert(
  job: Job | { slides: string; password?: string },
  file: Uint8Array
): Promise<Result> {
  try {
    if (!('slides' in job)) return await inWorker(job, file)
    // Without its password; a file that has none comes back as it is.
    const opened = await inWorker({ unlock: job.slides, password: job.password }, file)
    if (!opened.data) return opened
    return await slides(job.slides, opened.data, job.password)
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
