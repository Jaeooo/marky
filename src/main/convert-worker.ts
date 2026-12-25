// Runs in an Electron utility process: Office and e-book conversion parses whole files
// synchronously (xlsx), which would freeze every window if done in the main process.
import { convertToHtml, readUnlocked } from './convert'
import { documentPages } from './document-pages'

/** To make a page of a file, to read its text for a search, or only to take its password off. */
export type Job = { password?: string } & (
  { path: string; tempDir: string } | { read: string } | { unlock: string }
)

process.parentPort.on('message', async ({ data }: { data: Job }) => {
  try {
    process.parentPort.postMessage(
      'read' in data
        ? { pages: await documentPages(data.read, data.password) }
        : 'unlock' in data
          ? { data: await readUnlocked(data.unlock, data.password) }
          : { target: await convertToHtml(data.path, data.tempDir, data.password) }
    )
  } catch (error) {
    process.parentPort.postMessage({
      error: error instanceof Error ? error.message : String(error)
    })
  }
})
