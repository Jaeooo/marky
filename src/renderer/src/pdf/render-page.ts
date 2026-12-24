import type { PageViewport, PDFPageProxy, TextLayer } from 'pdfjs-dist'
import { inReadingOrder } from '../../../shared/reading-order'
import { addPdfComments } from './comment-marks'
import { rememberText } from './copy'
import { addPdfLinks } from './links'
import { pageViewport, type PageBox } from './viewport'

/** pdf.js's own viewer caps a page canvas at 2^25 pixels; so does Muni. */
const MAX_CANVAS_PIXELS = 2 ** 25

const drawnPages = new WeakMap<Element, { page: PDFPageProxy; viewport: PageViewport }>()

/** What a page on screen was drawn from; its text layer goes with each drawing. */
export function drawnPage(
  element: HTMLElement
): { page: PDFPageProxy; viewport: PageViewport } | undefined {
  const layer = element.querySelector('.pdf-text-layer')
  return layer ? drawnPages.get(layer) : undefined
}

/**
 * One element for each line. The document styles have rules for "what follows", so a change
 * among a page's pieces restyles all pieces after it, 50ms on a dense page; this keeps it to
 * a line. steady-selection.ts makes such a change at every step of a drag.
 */
function groupLines(root: HTMLElement): void {
  const lines: HTMLElement[] = []
  let line: HTMLElement | undefined
  for (const piece of [...root.children]) {
    if (!line) {
      line = document.createElement('div')
      line.className = 'pdf-text-line'
      lines.push(line)
    }
    line.append(piece)
    if (piece.nodeName === 'BR') line = undefined
  }
  root.replaceChildren(...lines)
}

/** Canvas pixels and selectable text share one CSS viewport, including rotation. */
export function renderPdfPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  container: HTMLDivElement,
  zoom: number,
  box?: PageBox
): { promise: Promise<TextLayer | undefined>; cancel: () => void } {
  const viewport = pageViewport(page, zoom, box)
  // A big zoom on a HiDPI screen can ask for a canvas past what Chromium will draw
  // (blank page) or hold several of; past the cap, draw fewer pixels and let CSS scale.
  const pixelRatio = Math.min(
    window.devicePixelRatio || 1,
    Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height))
  )
  canvas.width = Math.ceil(viewport.width * pixelRatio)
  canvas.height = Math.ceil(viewport.height * pixelRatio)
  canvas.style.width = `${viewport.width}px`
  canvas.style.height = `${viewport.height}px`
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('PDF canvas is unavailable')
  // Sizing the canvas blanked it. Until its pixels are back the sheet shimmers (PdfView.css).
  canvas.removeAttribute('data-drawn')

  let cancelled = false
  let textLayer: TextLayer | undefined
  // Give each render its own root, so a cancelled text task cannot add stale
  // glyphs to the next page while its last asynchronous read finishes.
  const textRoot = document.createElement('div')
  textRoot.className = 'pdf-text-layer'
  textRoot.style.setProperty('--scale-factor', String(viewport.scale))
  container.replaceChildren(textRoot)
  drawnPages.set(textRoot, { page, viewport })
  const canvasTask = page.render({
    canvasContext: ctx,
    viewport,
    transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0]
  })
  void canvasTask.promise.then(
    () => {
      if (!cancelled) canvas.setAttribute('data-drawn', '')
    },
    () => undefined // cancelled or failed: the caller's promise reports it
  )
  const textPromise = (async () => {
    const [pdfjs, content] = await Promise.all([
      import('pdfjs-dist'),
      page.getTextContent({ disableNormalization: true })
    ])
    if (cancelled) return
    const ordered = { ...content, items: inReadingOrder(content.items) }
    textLayer = new pdfjs.TextLayer({
      textContentSource: ordered,
      container: textRoot,
      viewport
    })
    await textLayer.render()
    if (cancelled) return
    groupLines(textRoot)
    rememberText(textRoot, page, textLayer, ordered)
  })()
  // Not waited for: a page without its links is still a page.
  void addPdfLinks(page, viewport, container, () => !cancelled).catch(() => undefined)
  void addPdfComments(page, viewport, container, () => !cancelled).catch(() => undefined)
  return {
    promise: Promise.all([canvasTask.promise, textPromise]).then(() =>
      cancelled ? undefined : textLayer
    ),
    cancel: () => {
      cancelled = true
      canvasTask.cancel()
      textLayer?.cancel()
      textRoot.remove()
    }
  }
}
