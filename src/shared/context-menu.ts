import type { HighlightColor } from './highlight'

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

/** Which half of the window a document has when two are side by side. */
export type PaneSide = 'left' | 'right'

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
  /** Checked in the color menu: that of the highlight it changes, or the one a new one gets. */
  color: HighlightColor
}

/** What the fold items can do, where the reader clicked a Markdown heading. */
export interface FoldMenuState {
  canFold: boolean
  canUnfold: boolean
}

export interface CopiedTable {
  html: string
  text: string
}

export type ContextMenuRequest =
  | {
      type: 'document'
      selectionText: string
      /** The same text of a PDF in whole paragraphs. */
      cleanText?: string
      href?: string
      pdfSpread?: boolean
      pdfContinuous?: boolean
      /** A part of a page is fitted to the window. */
      pdfZoomed?: boolean
      /** The PDF page right-clicked. */
      pdfPage?: number
      highlight?: HighlightMenuState
      folds?: FoldMenuState
      /** The table right-clicked, ready to copy. */
      table?: CopiedTable
    }
  | { type: 'recent'; path: string }
