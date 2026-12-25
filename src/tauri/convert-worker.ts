// Converts a file or reads its text, away from the page: a large workbook takes seconds. What
// Electron's utility process did (src/main/convert-worker.ts); one worker for each job.
import './node/globals'
import type { Job } from '../main/convert-worker'
import { FOLDER, setInput, written } from './node/fs'

/** What a job gives. `files` are to be written into one folder; `target` is the page in it. */
export interface Result {
  target?: string
  files?: { name: string; data: Uint8Array }[]
  pages?: string[]
  data?: Uint8Array
  error?: string
}

async function run(job: Job, file: Uint8Array): Promise<Result> {
  setInput(file)
  const { convertToHtml, readUnlocked } = await import('../main/convert')
  if ('read' in job) {
    const { documentPages } = await import('../main/document-pages')
    return { pages: await documentPages(job.read, job.password) }
  }
  if ('unlock' in job) return { data: await readUnlocked(job.unlock, job.password) }
  const target = await convertToHtml(job.path, '', job.password)
  const files = [...written].map(([path, data]) => ({ name: path.slice(FOLDER.length), data }))
  return { target: target.slice(FOLDER.length), files }
}

onmessage = ({ data: { job, file } }: MessageEvent<{ job: Job; file: Uint8Array }>) => {
  void run(job, file)
    .catch((error): Result => ({ error: error instanceof Error ? error.message : String(error) }))
    .then((result) => postMessage(result))
}
