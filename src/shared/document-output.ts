import type { AppSettings } from './settings'

export type DocumentOutputAction = 'print' | 'pdf'

/** The reading settings that paper follows; the rest is for the screen. */
export type OutputStyle = Pick<AppSettings, 'lineSpacing' | 'readingFont' | 'textAlignment'>

export interface OutputDocument extends OutputStyle {
  title: string
  source: string
  baseUrl: string
}
