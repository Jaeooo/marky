// Runs in an Electron utility process: Office and e-book conversion parses whole files
// synchronously (xlsx), which would freeze every window if done in the main process.
import { convertToHtml } from './convert'

process.parentPort.once(
  'message',
  async ({ data }: { data: { path: string; tempDir: string } }) => {
    try {
      process.parentPort.postMessage({ target: await convertToHtml(data.path, data.tempDir) })
    } catch (error) {
      process.parentPort.postMessage({
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }
)
