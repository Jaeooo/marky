export interface DocumentViewState {
  zoom: number
  hasHeadings: boolean
  sidebarOpen: boolean
  settingsOpen: boolean
}

export type ContextMenuRequest =
  { type: 'document'; selectionText: string; href?: string } | { type: 'recent'; path: string }
