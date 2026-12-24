/** Focus mode: only the document shows. The bars and the sidebar come back at the window's edges. */
export interface FocusState {
  on: boolean
  /** What the mouse at a window edge has brought back over the document. */
  show: 'bars' | 'sidebar' | null
  /** Just started here: say how it ends. */
  hint?: boolean
}
