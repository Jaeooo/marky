export type FolderSort = 'name' | 'date'

export interface FolderEntry {
  name: string
  path: string
  directory: boolean
  /** Last change, in ms: only when sorted by date. */
  modified?: number
}

/** Folders in the sidebar that changed on disk, and whether the next change will be noticed. */
export interface FolderChange {
  dirs: string[]
  watching: boolean
}

export interface FolderMatch {
  path: string
  name: string
  /** 1-based line of the first match, or 0 when only the file name matched. */
  line: number
  snippet: string
}
