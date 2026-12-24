import { readdir, stat } from 'fs/promises'
import { join } from 'path'
import type { FolderEntry, FolderSort } from '../shared/folder'
import { OPEN_EXT } from './document-links'

const MAX_ENTRIES = 2000
const SKIPPED_FOLDERS = new Set(['node_modules'])
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * One level of a folder: sub-folders first, then the files Muni can open, by name or the
 * latest change first. Hidden names are left out.
 */
export async function listFolder(dir: string, sort: FolderSort = 'name'): Promise<FolderEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const shown: FolderEntry[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const directory = entry.isDirectory()
    if (directory ? SKIPPED_FOLDERS.has(entry.name) : !entry.isFile() || !OPEN_EXT.test(entry.name))
      continue
    shown.push({ name: entry.name, path: join(dir, entry.name), directory })
  }
  if (sort === 'date') {
    await Promise.all(
      shown.map(async (entry) => {
        // Gone since it was listed: the watcher brings a new list.
        entry.modified = await stat(entry.path).then(
          (s) => s.mtimeMs,
          () => 0
        )
      })
    )
  }
  shown.sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) ||
      (b.modified ?? 0) - (a.modified ?? 0) ||
      names.compare(a.name, b.name)
  )
  return shown.slice(0, MAX_ENTRIES)
}
