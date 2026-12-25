export type DocumentKind =
  | 'pdf'
  | 'markdown'
  | 'text'
  | 'code'
  | 'notebook'
  | 'html'
  | 'word'
  | 'slides'
  | 'hangul'
  | 'sheet'
  | 'ebook'
  | 'image'
  | 'media'

/** What the file system knows about the open document. */
export interface FileInfo {
  path: string
  name: string
  folder: string
  kind: DocumentKind
  /** In capitals and without the dot; empty when the name has none. */
  extension: string
  /** The rest is missing for a file that is gone. Times are in milliseconds. */
  size?: number
  created?: number
  changed?: number
  /** A PDF that was opened with a password. */
  password: boolean
}
