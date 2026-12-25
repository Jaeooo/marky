// Runs in each of Muni's pages right after the preload script: what Electron's main process did
// in windows and processes of its own, and here only a page can do.
import { ipcRenderer } from './electron'
import './frame'
import { reportInput } from './keys'
import type { Job } from '../main/convert-worker'

reportInput(window)

ipcRenderer.on(
  'convert:run',
  async (_event, id: number, job: Job | { slides: string }, file: Uint8Array) => {
    const { convert } = await import('./converter')
    ipcRenderer.send('convert:done', id, await convert(job, file))
  }
)
