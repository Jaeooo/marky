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
  /** 1-based line of the first match in a text file; 0 for any other match. */
  line: number
  /** The PDF page of the first match. */
  page?: number
  /** The text around the match; empty when only the file name matched. */
  snippet: string
}

/** A folder search's first results. */
export interface FolderSearch {
  matches: FolderMatch[]
  /** Documents are still being read: their matches follow as FolderSearchUpdate. */
  reading: boolean
}

export interface FolderSearchUpdate {
  dir: string
  query: string
  match?: FolderMatch
  /** The last update of this search. */
  done?: boolean
}
