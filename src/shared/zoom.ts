export const DOCUMENT_ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
export const DEFAULT_DOCUMENT_ZOOM_INDEX = DOCUMENT_ZOOM_STEPS.indexOf(1)
export type ZoomAction = 'in' | 'out' | 'reset'
