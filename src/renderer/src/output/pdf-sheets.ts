import { OUTPUT_ERRORS, type OutputPdf } from '../../../shared/document-output'
import { pageViewport } from '../pdf/viewport'
import EncodeWorker from './encode-page.worker?worker'

/** What common printers draw text at; a sheet is a picture, so this is its sharpness. */
const PRINT_DPI = 300
/** From here on every page gets fewer pixels, so that a long book still fits in memory. */
const FULL_DPI_PAGES = 500
const MIN_DPI = 150
/** The most pixels Chromium draws reliably on a canvas (see render-page.ts): a poster gets fewer. */
const MAX_CANVAS_PIXELS = 2 ** 25
const ENCODERS = 2
/** A short document is ready before this, and shows no progress. */
const PROGRESS_DELAY_MS = 700
const PROGRESS_INTERVAL_MS = 200

export function printDpi(pages: number): number {
  return Math.max(MIN_DPI, PRINT_DPI * Math.min(1, Math.sqrt(FULL_DPI_PAGES / pages)))
}

/** Pixels per point for a page of this size, in points. */
export function printScale(width: number, height: number, dpi: number): number {
  return Math.min(dpi / 72, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)))
}

interface Encoder {
  worker: Worker
  /** The page it works on, until that is a loaded picture on its sheet. */
  done: Promise<void>
}

/**
 * JPEG, in workers: canvas.toBlob waits for idle time and takes five times as long, and
 * Chromium hands a JPEG to the printer as it is, but packs a PNG anew.
 */
async function encode(worker: Worker, bitmap: ImageBitmap, image: HTMLImageElement): Promise<void> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<Blob>) => resolve(event.data)
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage(bitmap, [bitmap])
  })
  const url = URL.createObjectURL(blob)
  try {
    // Loaded, not decoded: Chromium decodes each picture only when it prints its page.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Page picture could not be loaded'))
      image.src = url
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Fills `root` with one sheet for each page, as big as the page, whatever the screen shows. */
export async function preparePdfSheets(
  root: HTMLElement,
  pdf: OutputPdf,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void
): Promise<void> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default
  // Before pdf.js takes the bytes: in development React runs this twice.
  if (signal.aborted) return
  const task = pdfjs.getDocument({ data: pdf.data, password: pdf.password })
  const encoders: Encoder[] = Array.from({ length: ENCODERS }, () => ({
    worker: new EncodeWorker(),
    done: Promise.resolve()
  }))
  try {
    const doc = await task.promise
    const permissions = await doc.getPermissions()
    if (permissions && !permissions.includes(pdfjs.PermissionFlag.PRINT))
      throw new Error(OUTPUT_ERRORS.forbidden)
    // Some files allow only a rough print.
    const rough = permissions && !permissions.includes(pdfjs.PermissionFlag.PRINT_HIGH_QUALITY)
    const dpi = rough ? MIN_DPI : printDpi(doc.numPages)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('PDF canvas is unavailable')
    const style = document.createElement('style')
    root.replaceChildren(style)
    const papers = new Set<string>()
    let reported = performance.now() + PROGRESS_DELAY_MS - PROGRESS_INTERVAL_MS

    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number)
      const { width, height } = pageViewport(page, 1)
      const viewport = pageViewport(page, printScale(width, height, dpi))
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvasContext: context, viewport, intent: 'print' }).promise
      page.cleanup()

      const encoder = encoders[number % ENCODERS]
      await encoder.done
      if (signal.aborted) return
      // Chromium rounds paper to whole points. The pixel less keeps a sheet from being a
      // fraction taller than its paper, which would add a blank one.
      const [paperWidth, paperHeight] = [Math.round(width), Math.round(height)]
      const paper = `pdf-${paperWidth}x${paperHeight}`
      if (!papers.has(paper)) {
        papers.add(paper)
        style.append(`@page ${paper} { size: ${paperWidth}pt ${paperHeight}pt; margin: 0 }\n`)
      }
      const image = new Image()
      const sheet = document.createElement('div')
      sheet.className = 'pdf-sheet'
      sheet.style.setProperty('page', paper)
      sheet.style.setProperty('height', `calc(${paperHeight}pt - 1px)`)
      sheet.append(image)
      root.append(sheet)
      encoder.done = encode(encoder.worker, await createImageBitmap(canvas), image)

      if (number < doc.numPages && performance.now() - reported >= PROGRESS_INTERVAL_MS) {
        reported = performance.now()
        onProgress(number, doc.numPages)
      }
    }
    await Promise.all(encoders.map((encoder) => encoder.done))
  } catch (error) {
    if ((error as Error).name === 'PasswordException') throw new Error(OUTPUT_ERRORS.locked)
    throw error
  } finally {
    encoders.forEach(({ worker }) => worker.terminate())
    void task.destroy()
  }
}
