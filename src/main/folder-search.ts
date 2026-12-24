import { readdir, stat } from 'fs/promises'
import { join, relative } from 'path'
import type { FolderMatch } from '../shared/folder'
import { CODE_EXTENSIONS, MARKDOWN_EXTENSIONS } from './document-links'
import { readText } from './text-file'

const MAX_RESULTS = 200
const MAX_FILES = 3000
const MAX_FILE_BYTES = 1024 * 1024
const SKIPPED_FOLDERS = new Set(['node_modules'])
const TEXT_EXTENSIONS = new Set([...MARKDOWN_EXTENSIONS, ...Object.keys(CODE_EXTENSIONS)])
const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''

/**
 * Case-insensitive search of the file names and text of Markdown and text files below `root`.
 * One result per file: the first matching line. shortcut: reads files one by one with no index,
 * fine for a notes folder; build an index if folders reach tens of thousands of files.
 */
export async function searchFolder(
  root: string,
  query: string,
  /** False once a newer search replaced this one: the walk stops early. */
  isCurrent: () => boolean = () => true
): Promise<FolderMatch[]> {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const results: FolderMatch[] = []
  let scanned = 0
  const walk = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const entry of entries) {
      if (results.length >= MAX_RESULTS || scanned >= MAX_FILES || !isCurrent()) return
      if (entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) await walk(path)
        continue
      }
      if (!entry.isFile() || !TEXT_EXTENSIONS.has(extensionOf(entry.name))) continue
      scanned++
      const nameHit = entry.name.toLowerCase().includes(needle)
      let hit: { line: number; snippet: string } | null = null
      try {
        if ((await stat(path)).size <= MAX_FILE_BYTES) {
          const lines = (await readText(path)).split(/\r?\n/)
          const index = lines.findIndex((line) => line.toLowerCase().includes(needle))
          if (index >= 0) hit = { line: index + 1, snippet: lines[index].trim().slice(0, 160) }
        }
      } catch {
        // Unreadable file: the name can still match.
      }
      if (hit || nameHit)
        results.push({
          path,
          name: relative(root, path),
          line: hit?.line ?? 0,
          snippet: hit?.snippet ?? ''
        })
    }
  }
  await walk(root)
  return results
}
