export interface DocumentViewState {
  zoom: number
  hasHeadings: boolean
  /** A folder is open in the sidebar. */
  hasFolder: boolean
  sidebarOpen: boolean
  settingsOpen: boolean
  /** A PDF shown two pages side by side. */
  pdfSpread: boolean
}

/** The document's side a panel is on: the sidebar's, or the Ask panel's. */
export type PanelSide = 'left' | 'right'

/** The line on a panel's edge: under the pointer, being dragged, or not shown. */
export type EdgeLine = 'hover' | 'drag' | null

/** Where Windows' document card sits under the tab bar, in CSS px from each window edge. */
export interface PanelEdges {
  /** Past the sidebar rail and the open sidebar. */
  left: number
  /** The agent panel's width while it is open. */
  right: number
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
