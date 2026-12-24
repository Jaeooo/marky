import type { WebContents } from 'electron'
import { existsSync } from 'fs'
import { readFile } from 'fs/promises'
import { watch } from 'chokidar'
import { asMarkdown } from './document-links'
import { openDocs, PAGE_EXT, PDF_EXT, watchers } from './docs'
import { reloadPage } from './html-pages'
import { isCompletePdf } from './pdf-file'
import { readText } from './text-file'

/** How long a deleted file may stay gone before the reader is told (save-by-rename comes back). */
const MISSING_GRACE_MS = 1500

export function watchFile(doc: WebContents, filePath: string): void {
  void watchers.get(doc.id)?.close()
  const pdf = PDF_EXT.test(filePath)
  let missing: ReturnType<typeof setTimeout> | undefined
  const setMissing = (gone: boolean): void => {
    // A timer can outlive this watcher; the file's state on disk decides.
    if (gone && existsSync(filePath)) return
    if (!doc.isDestroyed() && openDocs.get(doc.id) === filePath) doc.send('file:missing', gone)
  }
  // Copy tools such as scp write a PDF in chunks: reload once its size settles.
  const watcher = watch(filePath, {
    ignoreInitial: true,
    awaitWriteFinish: pdf && { stabilityThreshold: 1000 }
  })
  const reload = async (): Promise<void> => {
    clearTimeout(missing)
    setMissing(false)
    try {
      if (PAGE_EXT.test(filePath)) {
        reloadPage(doc, filePath)
        return
      }
      if (pdf) {
        const data = await readFile(filePath)
        // A write that stalled past the threshold is still partial: the next event brings the rest.
        if (isCompletePdf(data) && !doc.isDestroyed())
          doc.send('file:changed-pdf', { path: filePath, data })
        return
      }
      const content = await readText(filePath)
      if (!doc.isDestroyed())
        doc.send('file:changed', { path: filePath, content: asMarkdown(filePath, content) })
    } catch {
      /* file briefly unavailable during save — ignore */
    }
  }
  // Replace-by-rename arrives as unlink then add (or change, depending on the platform).
  watcher.on('change', reload).on('add', reload)
  // Deleted or moved away: the reader keeps the last copy, with a note that it is gone.
  watcher.on('unlink', () => {
    clearTimeout(missing)
    missing = setTimeout(() => setMissing(true), MISSING_GRACE_MS)
  })
  watchers.set(doc.id, watcher)
}
