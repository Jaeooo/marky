import { utilityProcess, type UtilityProcess } from 'electron'
import { stat } from 'fs/promises'
import { join } from 'path'
import { filePasswords } from './pdf-file'

// Texts of documents for the folder search, read in a utility process (convert-worker.ts):
// a long PDF or book would freeze every window.

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_READ_TIME = 60_000
const MAX_IDLE_TIME = 30_000
/** All texts kept, about 100 MB. */
const MAX_CHARACTERS = 50_000_000

interface Entry {
  version: string
  length: number
  pages: Promise<string[] | null>
}

/**
 * By path, the ones used longest ago first. shortcut: in memory, so the first search after a
 * start reads the folder again; keep the texts on disk if that is too slow for large folders.
 */
const texts = new Map<string, Entry>()
let worker: UtilityProcess | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let queue: Promise<unknown> = Promise.resolve()

function startWorker(): UtilityProcess {
  const child = utilityProcess.fork(join(__dirname, 'convert-worker.js'), [], {
    serviceName: 'Muni document reading'
  })
  child.once('exit', () => {
    if (worker === child) worker = undefined
  })
  return child
}

function stopWorker(): void {
  worker?.kill()
  worker = undefined
}

/** One file at a time, so a file that stops the process or never ends spoils only itself. */
function read(path: string, password?: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    clearTimeout(idle)
    const child = (worker ??= startWorker())
    const finish = (pages: string[] | null): void => {
      clearTimeout(deadline)
      child.off('message', onMessage)
      child.off('exit', onExit)
      idle = setTimeout(stopWorker, MAX_IDLE_TIME)
      resolve(pages)
    }
    const onMessage = (reply: { pages?: string[] }): void => finish(reply.pages ?? null)
    const onExit = (): void => finish(null)
    const deadline = setTimeout(() => {
      stopWorker()
      finish(null)
    }, MAX_READ_TIME)
    child.on('message', onMessage)
    child.on('exit', onExit)
    child.postMessage({ read: path, password })
  })
}

function forgetOldest(): void {
  let total = 0
  for (const { length } of texts.values()) total += length
  for (const [path, { length }] of texts) {
    if (total <= MAX_CHARACTERS) return
    texts.delete(path)
    total -= length
  }
}

/** The document's text by page, or null when it has none that can be read. */
export async function readPages(path: string): Promise<string[] | null> {
  const { mtimeMs, size } = await stat(path)
  if (size > MAX_FILE_BYTES) return null
  const password = filePasswords.get(path)
  const version = [mtimeMs, size, password].join('\0')
  let entry = texts.get(path)
  if (entry?.version !== version) {
    const pages = queue.then(() => read(path, password))
    queue = pages
    const added: Entry = { version, length: 0, pages }
    void pages.then((list) => {
      added.length = list?.reduce((sum, page) => sum + page.length, 0) ?? 0
      forgetOldest()
    })
    entry = added
  }
  texts.delete(path)
  texts.set(path, entry)
  return entry.pages
}
