import type { AppSettings } from './settings'

export type DocumentOutputAction = 'print' | 'pdf'

/** The reading settings that paper follows; the rest is for the screen. */
export type OutputStyle = Pick<AppSettings, 'lineSpacing' | 'readingFont' | 'textAlignment'>

export interface OutputText extends OutputStyle {
  title: string
  source: string
  baseUrl: string
}

export interface OutputPdf {
  title: string
  data: Uint8Array
  /** What opened a protected file. */
  password?: string
}

export type OutputDocument = OutputText | OutputPdf

/** Pages ready so far; null when nothing is being prepared any more. */
export type OutputProgress = { done: number; total: number } | null

/** Why a PDF is not printed, as the text to show: the output window sends the key to main. */
export const OUTPUT_ERRORS = {
  forbidden: 'output.printForbidden',
  locked: 'output.pdfLocked'
}
