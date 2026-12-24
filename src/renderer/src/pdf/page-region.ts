import type { AgentSubject } from '../../../shared/agent'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The box between two corners, kept inside `bounds`. */
export function boxBetween(a: [number, number], b: [number, number], bounds: Box): Box {
  const x = (value: number): number => Math.min(bounds.right, Math.max(bounds.left, value))
  const y = (value: number): number => Math.min(bounds.bottom, Math.max(bounds.top, value))
  return {
    left: x(Math.min(a[0], b[0])),
    top: y(Math.min(a[1], b[1])),
    right: x(Math.max(a[0], b[0])),
    bottom: y(Math.max(a[1], b[1]))
  }
}

/** Longest side of the picture sent; models scale larger ones down. */
const PICTURE_SIDE = 1568
/** Longest side of the copy kept in the conversation. */
const THUMB_SIDE = 480
/** Past this many characters a PNG, a photo then, goes as JPEG. */
const PNG_LIMIT = 3_000_000

/** A PDF page's part inside `box` (window coordinates), as a picture and its text. */
export function pageRegion(page: HTMLElement, box: Box): AgentSubject | null {
  const canvas = page.querySelector('canvas')
  if (!canvas?.hasAttribute('data-drawn')) return null
  const bounds = canvas.getBoundingClientRect()
  // shortcut: as sharp as the page on screen; render the part anew if small print at low zoom reads badly.
  const ratio = canvas.width / bounds.width
  const width = (box.right - box.left) * ratio
  const height = (box.bottom - box.top) * ratio
  const draw = (side: number): HTMLCanvasElement => {
    const scale = Math.min(1, side / Math.max(width, height))
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(width * scale))
    out.height = Math.max(1, Math.round(height * scale))
    const ctx = out.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.imageSmoothingQuality = 'high'
    const x = (box.left - bounds.left) * ratio
    const y = (box.top - bounds.top) * ratio
    ctx.drawImage(canvas, x, y, width, height, 0, 0, out.width, out.height)
    return out
  }
  const picture = draw(PICTURE_SIDE)
  const png = picture.toDataURL('image/png')
  return {
    page: Number(page.dataset.pdfPage),
    text: regionText(page, box) || undefined,
    image: png.length > PNG_LIMIT ? picture.toDataURL('image/jpeg', 0.85) : png,
    thumb: draw(THUMB_SIDE).toDataURL('image/jpeg', 0.8)
  }
}

/** The characters whose centers are in the box. A PDF's text comes in pieces of up to a line. */
function regionText(page: HTMLElement, box: Box): string {
  let text = ''
  let lastTop: number | null = null
  const range = document.createRange()
  for (const span of page.querySelectorAll<HTMLElement>('.pdf-text-layer span')) {
    const node = span.firstChild
    if (!(node instanceof Text)) continue
    const rect = span.getBoundingClientRect()
    const middle = (rect.top + rect.bottom) / 2
    if (middle < box.top || middle > box.bottom) continue
    if (rect.right < box.left || rect.left > box.right) continue
    let piece = node.data
    if (rect.left < box.left || rect.right > box.right)
      piece = [...node.data.matchAll(/./gsu)]
        .filter(({ 0: char, index }) => {
          range.setStart(node, index)
          range.setEnd(node, index + char.length)
          const at = range.getBoundingClientRect()
          const center = (at.left + at.right) / 2
          return center >= box.left && center <= box.right
        })
        .map(([char]) => char)
        .join('')
    if (!piece) continue
    if (lastTop !== null && Math.abs(middle - lastTop) > rect.height / 2) text += '\n'
    lastTop = middle
    text += piece
  }
  return text.trim()
}
