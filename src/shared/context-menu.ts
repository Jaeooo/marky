export interface DocumentViewState {
  zoom: number
  hasHeadings: boolean
  /** A folder is open in the sidebar. */
  hasFolder: boolean
  sidebarOpen: boolean
  /** Outline width in CSS px; Windows' tab bar lines its left column up with it. */
  sidebarWidth: number
  /** Agent panel width in CSS px, 0 when closed; the tab bar keeps a column over it. */
  agentWidth: number
  settingsOpen: boolean
  /** A PDF shown two pages side by side. */
  pdfSpread: boolean
}

/** What the highlight items of the document menu can do where the reader clicked. */
export interface HighlightMenuState {
  canAdd: boolean
  canRemove: boolean
}

export type ContextMenuRequest =
  | {
      type: 'document'
      selectionText: string
      href?: string
      pdfSpread?: boolean
      pdfContinuous?: boolean
      /** The PDF page right-clicked. */
      pdfPage?: number
      highlight?: HighlightMenuState
    }
  | { type: 'recent'; path: string }
