export interface FolderEntry {
  name: string
  path: string
  directory: boolean
}

export interface FolderMatch {
  path: string
  name: string
  /** 1-based line of the first match, or 0 when only the file name matched. */
  line: number
  snippet: string
}
