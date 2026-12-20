export interface DocumentViewState {
  zoom: number
  hasHeadings: boolean
  sidebarOpen: boolean
  /** Outline width in CSS px; Windows' tab bar lines its left column up with it. */
  sidebarWidth: number
  settingsOpen: boolean
}

export type ContextMenuRequest =
  | { type: 'document'; selectionText: string; href?: string; pdfSpread?: boolean; pdfContinuous?: boolean }
  | { type: 'recent'; path: string }
