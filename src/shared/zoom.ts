export const DOCUMENT_ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
export const DEFAULT_DOCUMENT_ZOOM_INDEX = DOCUMENT_ZOOM_STEPS.indexOf(1)
/** The step above or below a zoom, which may lie between two steps; the last one at the end. */
export function nextZoomIndex(zoom: number, action: 'in' | 'out'): number {
  const last = DOCUMENT_ZOOM_STEPS.length - 1
  if (action === 'out') return Math.max(0, DOCUMENT_ZOOM_STEPS.filter((s) => s < zoom).length - 1)
  const next = DOCUMENT_ZOOM_STEPS.findIndex((step) => step > zoom)
  return next < 0 ? last : next
}
export type ZoomAction = 'in' | 'out' | 'reset'
