import { MAX_PICTURE_PIXELS } from '../../../shared/picture'
import { MIN_REGION, type Box } from './page-region'
import { drawnPage } from './render-page'

/** Dots for each of the PDF's points: 300 dpi. */
const PRINT_SCALE = 300 / 72

/**
 * What of `box` lies on the pages, all in window px, and how many picture pixels each window
 * px gets. `zoom`: window px for each of the PDF's points.
 */
export function pictureFrame(
  box: Box,
  pages: Box[],
  zoom: number,
  screenRatio: number
): (Box & { ratio: number }) | null {
  const left = Math.max(box.left, Math.min(...pages.map((page) => page.left)))
  const top = Math.max(box.top, Math.min(...pages.map((page) => page.top)))
  const right = Math.min(box.right, Math.max(...pages.map((page) => page.right)))
  const bottom = Math.min(box.bottom, Math.max(...pages.map((page) => page.bottom)))
  if (right - left < MIN_REGION || bottom - top < MIN_REGION) return null
  const ratio = Math.min(
    // Zoomed in far, the screen shows more than print has.
    Math.max(PRINT_SCALE / zoom, screenRatio),
    Math.sqrt(MAX_PICTURE_PIXELS / ((right - left) * (bottom - top)))
  )
  return { left, top, right, bottom, ratio }
}

/**
 * The part of the PDF pages inside `box` (window px) as a PNG, drawn anew for it: sharp at any
 * zoom, and in the paper's own colors whatever the theme does to the pages on screen.
 */
export async function regionPicture(
  elements: Iterable<HTMLElement>,
  box: Box
): Promise<Uint8Array | null> {
  // Where everything is now, before the first wait: the reader may scroll on meanwhile.
  const parts = [...elements].flatMap((element) => {
    const drawn = drawnPage(element)
    // The page's box can be taller than the page, beside a taller one.
    const at = element.querySelector('canvas')?.getBoundingClientRect()
    if (!drawn || !at) return []
    const within =
      at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top
    return within ? [{ ...drawn, at }] : []
  })
  if (!parts.length) return null
  const zoomOf = ({ viewport, at }: (typeof parts)[number]): number =>
    (viewport.scale * at.width) / viewport.width
  const frame = pictureFrame(
    box,
    parts.map(({ at }) => at),
    zoomOf(parts[0]),
    window.devicePixelRatio
  )
  if (!frame) return null
  const { ratio } = frame

  const picture = document.createElement('canvas')
  picture.width = Math.floor((frame.right - frame.left) * ratio)
  picture.height = Math.floor((frame.bottom - frame.top) * ratio)
  const context = picture.getContext('2d', { alpha: false })
  if (!context) throw new Error('No canvas for the picture')
  context.fillStyle = 'white'
  context.fillRect(0, 0, picture.width, picture.height)
  for (const part of parts) {
    const x = (part.at.left - frame.left) * ratio
    const y = (part.at.top - frame.top) * ratio
    const viewport = part.viewport.clone({ scale: zoomOf(part) * ratio })
    // Only what shows of the page: all of a big one could be more than a canvas holds.
    const left = Math.max(0, Math.floor(x))
    const top = Math.max(0, Math.floor(y))
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(picture.width, Math.ceil(x + viewport.width)) - left
    canvas.height = Math.min(picture.height, Math.ceil(y + viewport.height)) - top
    if (canvas.width < 1 || canvas.height < 1) continue
    await part.page.render({
      canvasContext: canvas.getContext('2d')!,
      viewport,
      transform: [1, 0, 0, 1, x - left, y - top]
    }).promise
    context.drawImage(canvas, left, top)
  }
  const blob = await new Promise<Blob | null>((done) => picture.toBlob(done, 'image/png'))
  if (!blob) throw new Error('No picture')
  return new Uint8Array(await blob.arrayBuffer())
}
