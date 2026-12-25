import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import { readFile, writeFile } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import { pathToFileURL } from 'url'
import {
  OUTPUT_ERRORS,
  type DocumentOutputAction,
  type OutputDocument,
  type OutputProgress,
  type OutputStyle
} from '../shared/document-output'
import { PDF_EXT } from './docs'
import { errorText } from './error-text'
import { filePasswords } from './pdf-file'
import { asMarkdown } from './document-links'
import { readText } from './text-file'

interface OutputJob {
  document: OutputDocument
  /** The document on screen that is being output. */
  contents: WebContents
  finish: (error?: string) => void
  progress: (done: number, total: number) => void
}

const CANCELLED = 'cancelled'

const jobs = new Map<number, OutputJob>()
const busyOwners = new Set<number>()

export function isDocumentOutputWindow(win: BrowserWindow): boolean {
  return jobs.has(win.webContents.id)
}

export function isDocumentOutputBusy(win: BrowserWindow): boolean {
  return busyOwners.has(win.id)
}

export function registerDocumentOutputHandlers(): void {
  ipcMain.handle('output:document', (event) => {
    const job = jobs.get(event.sender.id)
    if (!job || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Invalid output document sender')
    return job.document
  })
  ipcMain.on('output:ready', (event, error?: unknown) => {
    const job = jobs.get(event.sender.id)
    if (!job || event.senderFrame !== event.sender.mainFrame) return
    if (error !== undefined && typeof error !== 'string') return
    job.finish(error)
  })
  ipcMain.on('output:progress', (event, done: unknown, total: unknown) => {
    const job = jobs.get(event.sender.id)
    if (!job || event.senderFrame !== event.sender.mainFrame) return
    if (Number.isSafeInteger(done) && Number.isSafeInteger(total))
      job.progress(done as number, total as number)
  })
  ipcMain.on('output:cancel', (event) => {
    for (const job of jobs.values()) if (job.contents === event.sender) job.finish(CANCELLED)
  })
}

interface Options {
  owner: BrowserWindow
  contents: WebContents
  /** An HTML page, Office file or e-book: this page, as it is, goes to paper. */
  page?: WebContents
  path: string
  action: DocumentOutputAction
  style: OutputStyle
  locale: string
  t: (key: string, values?: Record<string, unknown>) => string
  onBusyChange: () => void
}

/** A job owns its renderer, readiness deadline and cleanup, never the reading window. */
export async function outputDocument({
  owner,
  contents,
  page,
  path,
  action,
  style,
  locale,
  t,
  onBusyChange
}: Options): Promise<void> {
  if (owner.isDestroyed() || busyOwners.has(owner.id)) return
  busyOwners.add(owner.id)
  onBusyChange()
  let output: BrowserWindow | undefined
  let outputId: number | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  const cancel = (): void => {
    if (outputId !== undefined) jobs.get(outputId)?.finish(CANCELLED)
  }
  const showProgress = (progress: OutputProgress): void => {
    if (!owner.isDestroyed()) owner.setProgressBar(progress ? progress.done / progress.total : -1)
    if (!contents.isDestroyed()) contents.send('output:progress', progress)
  }
  try {
    let destination: string | undefined
    if (action === 'pdf') {
      const result = await dialog.showSaveDialog(owner, {
        title: t('output.exportPdf'),
        defaultPath: join(dirname(path), `${basename(path, extname(path))}.pdf`),
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      })
      if (result.canceled || !result.filePath || owner.isDestroyed()) return
      destination = /\.pdf$/i.test(result.filePath) ? result.filePath : `${result.filePath}.pdf`
    }

    if (!page) {
      const title = basename(path)
      const document: OutputDocument = PDF_EXT.test(path)
        ? { title, data: await readFile(path), password: filePasswords.get(path) }
        : {
            title,
            source: asMarkdown(path, await readText(path)),
            baseUrl: pathToFileURL(path).href,
            ...style
          }
      if (owner.isDestroyed()) return
      output = new BrowserWindow({
        parent: owner,
        show: false,
        width: 794,
        height: 1123,
        backgroundColor: '#ffffff',
        autoHideMenuBar: true,
        webPreferences: {
          preload: join(__dirname, '../preload/index.js'),
          sandbox: false,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          additionalArguments: [`--app-locale=${locale}`, '--document-output']
        }
      })
      output.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      outputId = output.webContents.id
      output.webContents.on('will-navigate', (event) => event.preventDefault())
      const ready = new Promise<void>((resolve, reject) => {
        const finish = (error?: string): void => {
          clearTimeout(deadline)
          if (error) reject(new Error(error))
          else resolve()
        }
        // For a long PDF the time counts from its latest pages.
        const startDeadline = (): void => {
          clearTimeout(deadline)
          deadline = setTimeout(() => finish(t('output.prepareTimedOut')), 30_000)
        }
        jobs.set(outputId!, {
          document,
          contents,
          finish,
          progress: (done, total) => {
            startDeadline()
            showProgress({ done, total })
          }
        })
        startDeadline()
        contents.once('destroyed', cancel)
        output!.once('closed', () => finish(t('output.prepareFailed')))
        output!.webContents.once('render-process-gone', () => finish(t('output.prepareFailed')))
      })
      const loaded = process.env.ELECTRON_RENDERER_URL
        ? output.loadURL(process.env.ELECTRON_RENDERER_URL)
        : output.loadFile(join(__dirname, '../renderer/index.html'))
      await Promise.all([ready, loaded])
      showProgress(null)
    }
    const paper = page ?? output!.webContents

    if (destination) {
      const pdf = await paper.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        // Slides name the size of their paper; other pages leave it to pageSize.
        preferCSSPageSize: true,
        displayHeaderFooter: false,
        scale: 1
      })
      await writeFile(destination, pdf)
    } else {
      await new Promise<void>((resolve, reject) => {
        paper.print({ silent: false, printBackground: true, pageSize: 'A4' }, (ok, reason) => {
          if (ok || /cancel(?:ed|led)/i.test(reason)) resolve()
          else reject(new Error(reason))
        })
      })
    }
  } catch (error) {
    const { message } = error as Error
    if (!owner.isDestroyed() && message !== CANCELLED)
      dialog.showErrorBox(
        t('output.failedTitle'),
        Object.values(OUTPUT_ERRORS).includes(message) ? t(message) : errorText(error, t, 'write')
      )
  } finally {
    showProgress(null)
    contents.removeListener('destroyed', cancel)
    clearTimeout(deadline)
    if (output) {
      if (outputId !== undefined) jobs.delete(outputId)
      if (!output.isDestroyed()) output.destroy()
    }
    busyOwners.delete(owner.id)
    onBusyChange()
  }
}
