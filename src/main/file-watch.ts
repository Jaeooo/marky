import type { WebContents } from 'electron'
import { existsSync } from 'fs'
import { readFile, stat } from 'fs/promises'
import { watch } from 'chokidar'
import { asMarkdown } from './document-links'
import { openDocs, PAGE_EXT, PDF_EXT, watchers } from './docs'
import { reloadPage } from './html-pages'
import { isCompletePdf } from './pdf-file'
import { readText } from './text-file'

/** How long a deleted file may stay gone before the reader is told (save-by-rename comes back). */
const MISSING_GRACE_MS = 1500

/** Longer than chokidar drops a second event for, so the end of a save is not missed. */
const SETTLE_MS = 60

/**
 * Programs empty a file and then write it. Read in between, all its text would be gone, so
 * the size has to hold for a moment; a log written to all the time is read after five.
 */
async function settled(filePath: string): Promise<void> {
  let size = -1
  for (let i = 0; i < 5; i++) {
    const now = (await stat(filePath)).size
    if (now === size) return
    size = now
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  }
}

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
      await settled(filePath)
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
