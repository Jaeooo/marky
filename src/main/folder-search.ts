import { readdir, stat } from 'fs/promises'
import { join, relative } from 'path'
import type { FolderMatch } from '../shared/folder'
import { CODE_EXTENSIONS, MARKDOWN_EXTENSIONS, TEXTLESS_EXT, OPEN_EXT } from './document-links'
import { readText } from './text-file'

const MAX_RESULTS = 200
const MAX_FILES = 3000
const MAX_FILE_BYTES = 1024 * 1024
const SNIPPET_LENGTH = 160
/** Text before the match in a snippet from a document, which has no lines to begin at: the match shows in a narrow sidebar. */
const SNIPPET_LEAD = 8
const SKIPPED_FOLDERS = new Set(['node_modules'])
const TEXT_EXTENSIONS = new Set([...MARKDOWN_EXTENSIONS, ...Object.keys(CODE_EXTENSIONS)])
const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''

/**
 * Case-insensitive search below `root`: the names of the files Muni opens, and the text of
 * Markdown and text files. One result per file: the first matching line. `documents` are the
 * PDF, Office, HTML and e-book files, whose text takes longer: see `searchDocuments`.
 * shortcut: reads files one by one with no index, fine for a notes folder; build an index if
 * folders reach tens of thousands of files.
 */
export async function searchFolder(
  root: string,
  query: string,
  /** False once a newer search replaced this one: the walk stops early. */
  isCurrent: () => boolean = () => true
): Promise<{ matches: FolderMatch[]; documents: string[] }> {
  const needle = query.trim().toLowerCase()
  const matches: FolderMatch[] = []
  const documents: string[] = []
  if (!needle) return { matches, documents }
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
      if (matches.length >= MAX_RESULTS || scanned >= MAX_FILES || !isCurrent()) return
      if (entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) await walk(path)
        continue
      }
      if (!entry.isFile() || !OPEN_EXT.test(entry.name)) continue
      scanned++
      const nameHit = entry.name.toLowerCase().includes(needle)
      let hit: { line: number; snippet: string } | null = null
      if (TEXT_EXTENSIONS.has(extensionOf(entry.name)))
        try {
          if ((await stat(path)).size <= MAX_FILE_BYTES) {
            const lines = (await readText(path)).split(/\r?\n/)
            const index = lines.findIndex((line) => line.toLowerCase().includes(needle))
            if (index >= 0)
              hit = { line: index + 1, snippet: lines[index].trim().slice(0, SNIPPET_LENGTH) }
          }
        } catch {
          // Unreadable file: the name can still match.
        }
      else if (!TEXTLESS_EXT.test(entry.name)) documents.push(path)
      if (hit || nameHit)
        matches.push({
          path,
          name: relative(root, path),
          line: hit?.line ?? 0,
          snippet: hit?.snippet ?? ''
        })
    }
  }
  await walk(root)
  return { matches, documents }
}

/** Looks for `query` in the text of each document and hands over the first match in it. */
export async function searchDocuments(
  root: string,
  documents: string[],
  query: string,
  /** A document's text by page, white space as single spaces; null when it cannot be read. */
  readPages: (path: string) => Promise<string[] | null>,
  isCurrent: () => boolean,
  onMatch: (match: FolderMatch) => void
): Promise<void> {
  const needle = query.trim().replace(/\s+/g, ' ').toLowerCase()
  let found = 0
  for (const path of documents) {
    if (found >= MAX_RESULTS || !isCurrent()) return
    const pages = (await readPages(path).catch(() => null)) ?? []
    // Texts read before come at once: let the windows have a turn between two files.
    await new Promise(setImmediate)
    if (!isCurrent()) return
    for (const [index, text] of pages.entries()) {
      const at = text.toLowerCase().indexOf(needle)
      if (at < 0) continue
      const from = Math.max(0, at - SNIPPET_LEAD)
      found++
      onMatch({
        path,
        name: relative(root, path),
        line: 0,
        ...(/\.pdf$/i.test(path) ? { page: index + 1 } : {}),
        snippet: (from > 0 ? '…' : '') + text.slice(from, from + SNIPPET_LENGTH)
      })
      break
    }
  }
}
