import { mkdir, readdir, rm, stat, utimes, writeFile } from 'fs/promises'
import { dirname, join, relative } from 'path'
import { TEXTLESS_EXT, OPEN_EXT } from './document-links'

const MAX_FILES = 200
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_TIME = 60_000
const SKIPPED_FOLDERS = new Set(['node_modules'])

interface Options {
  readText: (path: string) => Promise<string | null>
  /** The question was stopped. */
  isStopped: () => boolean
  /** A folder never to enter: Muni's own copies, when they lie below the root. */
  avoid: string
}

/**
 * Copies the text of the documents below `root` into `dest`, one "<name>.txt" per file, so
 * a model can search them without access to the folder itself. Hidden files and links are
 * left out. Copies of unchanged files are kept from last time.
 * shortcut: 200 files, 60 seconds; what is over is counted as left out, and the next
 * question copies more. Index in the background if folders outgrow that.
 */
export async function copyFolderText(
  root: string,
  dest: string,
  { readText, isStopped, avoid }: Options
): Promise<{ files: number; left: number }> {
  const deadline = Date.now() + MAX_TIME
  const kept = new Set<string>()
  let left = 0
  const copy = async (path: string): Promise<void> => {
    const name = `${relative(root, path)}.txt`
    const target = join(dest, name)
    const { mtime, size } = await stat(path)
    const old = await stat(target).catch(() => null)
    if (old?.mtime.getTime() !== mtime.getTime()) {
      if (size > MAX_FILE_BYTES || Date.now() > deadline) throw new Error('left out')
      const text = await readText(path)
      if (text === null) throw new Error('no text')
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, text)
      await utimes(target, mtime, mtime)
    }
    kept.add(name)
  }
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const entry of entries) {
      if (isStopped()) return
      if (entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      // Links are neither here, so nothing outside the folder is reached through one.
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name) && path !== avoid && Date.now() < deadline)
          await walk(path)
      } else if (entry.isFile() && OPEN_EXT.test(entry.name) && !TEXTLESS_EXT.test(entry.name)) {
        if (kept.size >= MAX_FILES) left++
        else await copy(path).catch(() => left++)
      }
    }
  }
  await mkdir(dest, { recursive: true })
  await walk(root)
  // Files deleted, renamed or no longer included since the last question.
  if (!isStopped())
    for (const entry of await readdir(dest, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name)
      if (entry.isFile() && !kept.has(relative(dest, path))) await rm(path, { force: true })
    }
  return { files: kept.size, left }
}
