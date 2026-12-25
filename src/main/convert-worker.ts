// Runs in an Electron utility process: Office and e-book conversion parses whole files
// synchronously (xlsx), which would freeze every window if done in the main process.
import { convertToHtml } from './convert'
import { documentPages } from './document-pages'

/** To make a page of a file, or to read its text for a search. */
type Job = { path: string; tempDir: string } | { read: string; password?: string }

process.parentPort.on('message', async ({ data }: { data: Job }) => {
  try {
    process.parentPort.postMessage(
      'read' in data
        ? { pages: await documentPages(data.read, data.password) }
        : { target: await convertToHtml(data.path, data.tempDir) }
    )
  } catch (error) {
    process.parentPort.postMessage({
      error: error instanceof Error ? error.message : String(error)
    })
  }
})
