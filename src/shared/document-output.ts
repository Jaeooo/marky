import type { LineSpacing } from './settings'

export type DocumentOutputAction = 'print' | 'pdf'

export interface OutputDocument {
  title: string
  source: string
  baseUrl: string
  lineSpacing: LineSpacing
}
