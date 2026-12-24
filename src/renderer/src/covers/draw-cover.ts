import type { RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { COVER_SIZE } from '../../../shared/cover'
import { pageViewport } from '../pdf/viewport'
import { useCover } from './useCover'

function sheet(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = COVER_SIZE.width
  canvas.height = COVER_SIZE.height
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  return [canvas, context]
}

/** A page as wide as the cover: a tall one shows its top, a low one (a slide) sits in the middle. */
function pagePlace(width: number, height: number): { scale: number; top: number } {
  const scale = COVER_SIZE.width / width
  return { scale, top: Math.max(0, Math.round((COVER_SIZE.height - height * scale) / 2)) }
}

/**
 * The top of the first page: from its canvas when that is on screen, else (a document reopened
 * further down) drawn once, small. Null while no page of the document is drawn yet.
 */
async function pdfCover(doc: PDFDocumentProxy, view: HTMLElement): Promise<string | null> {
  if (!view.querySelector('canvas[data-drawn]')) return null
  const [canvas, context] = sheet()
  const page = view.querySelector<HTMLCanvasElement>('[data-pdf-page="1"] canvas[data-drawn]')
  if (page) {
    const { scale, top } = pagePlace(page.width, page.height)
    context.drawImage(page, 0, top, canvas.width, page.height * scale)
  } else {
    const first = await doc.getPage(1)
    const natural = pageViewport(first, 1)
    const { scale, top } = pagePlace(natural.width, natural.height)
    await first.render({
      canvasContext: context,
      viewport: pageViewport(first, scale),
      transform: [1, 0, 0, 1, 0, top]
    }).promise
  }
  return canvas.toDataURL('image/webp', 0.8)
}

export function usePdfCover(
  doc: PDFDocumentProxy | null,
  path: string,
  viewRef: RefObject<HTMLElement>
): void {
  useCover(path, doc, () => (doc && viewRef.current ? pdfCover(doc, viewRef.current) : null))
}

/** The middle of an image; a small one keeps its size. */
export async function saveImageCover(path: string, image: HTMLImageElement): Promise<void> {
  if (!(await window.marky.coverWanted(path))) return
  const { naturalWidth, naturalHeight } = image
  if (!naturalWidth || !naturalHeight) return
  const [canvas, context] = sheet()
  const scale = Math.min(1, Math.max(canvas.width / naturalWidth, canvas.height / naturalHeight))
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
  window.marky.saveCover(path, canvas.toDataURL('image/webp', 0.8))
}
