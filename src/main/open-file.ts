import { app, dialog } from 'electron'
import type { WebContents } from 'electron'
import { dirname, join, resolve } from 'path'
import { readdir, readFile, stat } from 'fs/promises'
import { pathToFileURL } from 'url'
import type { ReadingPosition } from '../shared/reading-position'
import { settings, t } from './app-settings'
import { CONVERT_EXTENSIONS, HEIC_EXT, LOCKED } from './convert'
import { convertedPage } from './convert-cache'
import {
  asMarkdown,
  isCodeFile,
  CODE_EXTENSIONS,
  CONVERT_EXT,
  IMAGE_EXT,
  MARKDOWN_EXTENSIONS,
  MEDIA_EXTENSIONS,
  OPEN_EXTENSIONS
} from './document-links'
import type { NavigationTarget } from './document-navigation'
import {
  docWindows,
  HTML_EXT,
  navigation,
  openDocs,
  PAGE_EXT,
  PDF_EXT,
  pendingFiles,
  readyDocs,
  watchers
} from './docs'
import { errorText } from './error-text'
import { watchFile } from './file-watch'
import { forgetPage, goInPage, guestRestores } from './html-pages'
import { addRecent, readingPositions } from './library'
import { filePasswords } from './pdf-file'
import { readText } from './text-file'
import { growWindow } from './window-frame'

// Reading a file and handing it to its document renderer.

/** Open a file in a document renderer now, or as soon as it is listening. */
export function openInDoc(doc: WebContents, filePath: string): void {
  if (readyDocs.has(doc.id)) void navigation.get(doc.id)?.open(resolve(filePath))
  else pendingFiles.set(doc.id, filePath)
}

/** The images in a file's folder, in Explorer/Finder order, for previous and next. */
async function siblingImages(filePath: string): Promise<string[]> {
  const dir = dirname(filePath)
  const names = (await readdir(dir)).filter((name) => IMAGE_EXT.test(name))
  return names
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map((name) => join(dir, name))
}

export async function loadFile(
  doc: WebContents,
  target: NavigationTarget,
  isCurrent: () => boolean
): Promise<{ position?: ReadingPosition } | null> {
  const filePath = target.path
  try {
    if (PDF_EXT.test(filePath)) {
      // A place in the PDF already on screen: no need to read it again.
      if (target.position && openDocs.get(doc.id) === filePath) {
        doc.send('pdf:go', { path: filePath, position: target.position })
        return { position: target.position }
      }
      const data = await readFile(filePath)
      if (!isCurrent() || doc.isDestroyed()) return null
      const position = target.position ??
        readingPositions.get(filePath) ?? {
          zoom: settings.defaultZoom,
          scrollTop: 0,
          scrollLeft: 0,
          page: 1
        }
      openDocs.set(doc.id, filePath)
      doc.send('file:opened-pdf', {
        path: filePath,
        data,
        position,
        arrived: Boolean(target.position),
        password: filePasswords.get(filePath)
      })
      watchFile(doc, filePath)
      addRecent(filePath)
      growWindow(doc)
      return { position }
    }

    if (HTML_EXT.test(filePath)) {
      // Likewise a place in the page already on screen.
      if (target.position && (await goInPage(doc, filePath, target.position)))
        return { position: target.position }
      if (!(await stat(filePath)).isFile()) throw new Error(t('dialog.notAFile'))
      if (!isCurrent() || doc.isDestroyed()) return null
      const image = IMAGE_EXT.test(filePath)
        ? {
            data: await readFile(
              HEIC_EXT.test(filePath)
                ? await convertedPage(filePath, app.getPath('temp'))
                : filePath
            ),
            siblings: await siblingImages(filePath)
          }
        : undefined
      let page = filePath
      let locked: { wrong: boolean } | undefined
      if (CONVERT_EXT.test(filePath))
        try {
          page = await convertedPage(filePath, app.getPath('temp'))
        } catch (err) {
          // Whatever went wrong, the next try asks for the password again.
          const wrong = filePasswords.delete(filePath)
          if (!(err instanceof Error) || err.message !== LOCKED) throw err
          locked = { wrong }
          if (isCurrent()) forgetPage(doc)
        }
      if (!isCurrent() || doc.isDestroyed()) return null
      // Pages scroll inside the webview; it restores this once the page has loaded.
      const position = PAGE_EXT.test(filePath)
        ? (target.position ?? readingPositions.get(filePath))
        : undefined
      if (position && !target.hash) guestRestores.set(doc.id, position)
      else guestRestores.delete(doc.id)
      doc.send('file:opened-html', {
        path: filePath,
        url: pathToFileURL(page).href + (target.hash ?? ''),
        image,
        locked
      })
      openDocs.set(doc.id, filePath)
      if (PAGE_EXT.test(filePath)) watchFile(doc, filePath)
      else {
        void watchers.get(doc.id)?.close()
        watchers.delete(doc.id)
      }
      addRecent(filePath)
      growWindow(doc)
      return { position }
    }

    const content = asMarkdown(filePath, await readText(filePath))
    if (!isCurrent() || doc.isDestroyed()) return null
    const position = target.position ??
      readingPositions.get(filePath) ?? {
        zoom: settings.defaultZoom,
        scrollTop: 0,
        scrollLeft: 0
      }
    openDocs.set(doc.id, filePath)
    doc.send('file:opened', {
      path: filePath,
      content,
      code: isCodeFile(filePath),
      baseUrl: pathToFileURL(filePath).href,
      position,
      arrived: Boolean(target.position),
      // A new link targets its fragment; back/forward restores that visit's position.
      hash: target.position ? undefined : target.hash
    })
    watchFile(doc, filePath)
    addRecent(filePath)
    growWindow(doc)
    return { position }
  } catch (err) {
    if (isCurrent() && !doc.isDestroyed())
      dialog.showErrorBox(t('dialog.openFailedTitle'), openErrorText(err, filePath))
    return null
  }
}

/** A reader-facing reason a file could not be opened, in the app's language. */
function openErrorText(err: unknown, path: string): string {
  const known = (err as NodeJS.ErrnoException | null)?.code !== undefined
  // A converter's own error is about the file's contents, not the disk.
  const reason =
    !known && (CONVERT_EXT.test(path) || HEIC_EXT.test(path))
      ? t('dialog.convertFailed')
      : errorText(err, t)
  return `${reason}\n\n${path}`
}

export async function openFileDialog(
  doc: WebContents,
  open: (doc: WebContents, paths: string[]) => void
): Promise<void> {
  const win = docWindows.get(doc)
  if (!win) return
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    // The first filter is the one the dialog starts with: show every openable document.
    filters: [
      { name: t('dialog.filters.documents'), extensions: OPEN_EXTENSIONS },
      { name: t('dialog.filters.markdown'), extensions: MARKDOWN_EXTENSIONS },
      { name: t('dialog.filters.pdf'), extensions: ['pdf'] },
      { name: t('dialog.filters.html'), extensions: ['html', 'htm'] },
      { name: t('dialog.filters.code'), extensions: Object.keys(CODE_EXTENSIONS) },
      { name: t('dialog.filters.media'), extensions: [...MEDIA_EXTENSIONS, 'tif', 'tiff'] },
      {
        name: t('dialog.filters.office'),
        extensions: [...CONVERT_EXTENSIONS.filter((name) => !/^tiff?$/.test(name)), 'ipynb']
      },
      { name: t('dialog.filters.all'), extensions: ['*'] }
    ]
  })
  if (!canceled) open(doc, filePaths)
}
