// The document's page converts Office files, e-books and pictures for the app: only a browser can
// draw slides, and the libraries for the others are here too. The app keeps the files.
import { LOCKED, sheetsPage } from '../main/convert'
import { OLD_SLIDES_LOCKED } from '../main/words'
import type { SlidesPage } from '../shared/page'
import type { Job, Result } from './convert-worker'

const DRAWING_LIMIT = 60_000

const startWorker = (): Worker =>
  new Worker(new URL('./convert-worker.ts', import.meta.url), { type: 'module' })

/** PDF.js in the worker sends messages of its own, for a page that is not there. */
const answer =
  (resolve: (result: Result) => void) =>
  ({ data }: MessageEvent<{ done?: Result }>): void => {
    if (data.done) resolve(data.done)
  }

function inWorker(job: Job, file: Uint8Array): Promise<Result> {
  const worker = startWorker()
  return new Promise<Result>((resolve) => {
    worker.onmessage = answer(resolve)
    worker.onerror = (event) => resolve({ error: event.message || 'Conversion stopped' })
    worker.postMessage({ job, file })
  }).finally(() => worker.terminate())
}

const READING_LIMIT = 60_000
const IDLE_LIMIT = 30_000
/** Reads texts for searches and questions, one file at a time: starting PDF.js for each would take longer. */
let reader: Worker | undefined
let idle: ReturnType<typeof setTimeout> | undefined

function stopReader(): void {
  reader?.terminate()
  reader = undefined
}

let last: Promise<unknown> = Promise.resolve()

function read(job: Job, file: Uint8Array): Promise<Result> {
  const next = last.then(() => readNow(job, file))
  last = next
  return next
}

function readNow(job: Job, file: Uint8Array): Promise<Result> {
  clearTimeout(idle)
  const worker = (reader ??= startWorker())
  let deadline: ReturnType<typeof setTimeout> | undefined
  return new Promise<Result>((resolve) => {
    // A file that stops the worker or never ends spoils only itself.
    const fail = (error: string): void => {
      stopReader()
      resolve({ error })
    }
    deadline = setTimeout(() => fail('Reading took too long'), READING_LIMIT)
    worker.onmessage = answer(resolve)
    worker.onerror = (event) => fail(event.message || 'Reading stopped')
    worker.postMessage({ job, file })
  }).finally(() => {
    clearTimeout(deadline)
    idle = setTimeout(stopReader, IDLE_LIMIT)
  })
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
    if ('read' in job || 'text' in job) return await read(job, file)
    if (!('slides' in job)) return await inWorker(job, file)
    // Without its password; a file that has none comes back as it is.
    const opened = await inWorker({ unlock: job.slides, password: job.password }, file)
    if (!opened.data) return opened
    return await slides(job.slides, opened.data, job.password)
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
