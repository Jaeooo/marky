export interface PreviewMedia {
  src: string
  label: string
  width: number
  height: number
  diagram?: boolean
}

export type OpenMediaPreview = (media: PreviewMedia, trigger: HTMLElement) => void

export function fitMediaScale(media: PreviewMedia, width: number, height: number): number {
  if (width <= 0 || height <= 0 || media.width <= 0 || media.height <= 0) return 1
  const fit = Math.min(width / media.width, height / media.height)
  // Vector diagrams can fill the viewport; avoid blurring small bitmap images.
  return media.diagram ? fit : Math.min(1, fit)
}

/** Snapshot a finished diagram as an isolated SVG image, keeping its theme and IDs separate. */
export function diagramPreview(svg: SVGSVGElement, label: string): PreviewMedia | null {
  const bounds = svg.viewBox.baseVal
  const width = bounds.width || svg.getBoundingClientRect().width
  const height = bounds.height || svg.getBoundingClientRect().height
  if (width <= 0 || height <= 0) return null
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  copy.style.removeProperty('max-width')
  copy.style.removeProperty('width')
  copy.style.removeProperty('height')
  const markup = new XMLSerializer().serializeToString(copy)
  return {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`,
    label,
    width,
    height,
    diagram: true
  }
}
