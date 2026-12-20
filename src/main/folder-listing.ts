import { readdir } from 'fs/promises'
import { join } from 'path'
import type { FolderEntry } from '../shared/folder'
import { OPEN_EXT } from './document-links'

const MAX_ENTRIES = 2000
const SKIPPED_FOLDERS = new Set(['node_modules'])

/** One level of a folder: sub-folders first, then the files Muni can open. Hidden names are left out. */
export async function listFolder(dir: string): Promise<FolderEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const shown: FolderEntry[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const directory = entry.isDirectory()
    if (directory ? SKIPPED_FOLDERS.has(entry.name) : !entry.isFile() || !OPEN_EXT.test(entry.name))
      continue
    shown.push({ name: entry.name, path: join(dir, entry.name), directory })
  }
  shown.sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  )
  return shown.slice(0, MAX_ENTRIES)
}
