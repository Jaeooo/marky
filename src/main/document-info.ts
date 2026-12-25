import { ipcMain, shell } from 'electron'
import { stat } from 'fs/promises'
import { basename, dirname, extname } from 'path'
import type { DocumentKind, FileInfo } from '../shared/document-info'
import { CONVERT_EXT, IMAGE_EXT, MARKDOWN_EXTENSIONS, MEDIA_EXT } from './document-links'
import { openDocs, PDF_EXT, senderDoc } from './docs'
import { filePasswords } from './pdf-file'

export function documentKind(path: string): DocumentKind {
  const extension = extname(path).slice(1).toLowerCase()
  if (PDF_EXT.test(path)) return 'pdf'
  if (IMAGE_EXT.test(path) || /^tiff?$/.test(extension)) return 'image'
  if (MEDIA_EXT.test(path)) return 'media'
  if (/^(doc[xm]?|odt|rtf)$/.test(extension)) return 'word'
  if (/^pp[ts][xm]?$/.test(extension)) return 'slides'
  if (extension === 'hwp' || extension === 'hwpx') return 'hangul'
  if (extension === 'epub') return 'ebook'
  if (CONVERT_EXT.test(path)) return 'sheet'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'ipynb') return 'notebook'
  if (MARKDOWN_EXTENSIONS.includes(extension)) return 'markdown'
  return ['txt', 'text', 'log'].includes(extension) ? 'text' : 'code'
}

export async function fileInfo(path: string): Promise<FileInfo> {
  const info = {
    path,
    name: basename(path),
    folder: dirname(path),
    kind: documentKind(path),
    extension: extname(path).slice(1).toUpperCase(),
    password: filePasswords.has(path)
  }
  const file = await stat(path).catch(() => null)
  if (!file) return info
  return {
    ...info,
    size: file.size,
    // Some file systems do not keep it.
    created: file.birthtimeMs > 0 ? file.birthtimeMs : undefined,
    changed: file.mtimeMs
  }
}

/** Both are only about the document open in the page that asks; it names no path. */
export function registerDocumentInfo(): void {
  ipcMain.handle('document:info', (e) => {
    const path = openDocs.get(senderDoc(e)?.id ?? -1)
    return path ? fileInfo(path) : null
  })
  ipcMain.on('document:show-in-folder', (e) => {
    const path = openDocs.get(senderDoc(e)?.id ?? -1)
    if (path) shell.showItemInFolder(path)
  })
}
