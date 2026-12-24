import { randomUUID } from 'crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { normalizeBookmark, sameSpot, type Bookmark } from '../shared/bookmark'
import type { ReadingPosition } from '../shared/reading-position'

const BOOKMARK_LIMIT = 500

/** Main owns one list of bookmarks for every window. Newest first. */
export class Bookmarks {
  private entries: Bookmark[] = []

  constructor(private filePath: string) {
    try {
      const saved: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
      if (!Array.isArray(saved)) return
      const seen = new Set<string>()
      for (const item of saved) {
        const entry = normalizeBookmark(item)
        if (entry && !seen.has(entry.id)) {
          seen.add(entry.id)
          this.entries.push(entry)
        }
      }
      this.entries = this.entries.slice(0, BOOKMARK_LIMIT)
    } catch {
      // First run or damaged list: start empty.
    }
  }

  list(): Bookmark[] {
    // Files that are not there are hidden, not forgotten: a drive that is unplugged
    // or a share that is offline brings its bookmarks back when it returns.
    return this.entries
      .filter((entry) => existsSync(entry.path))
      .map((entry) => ({ ...entry, position: { ...entry.position } }))
  }

  add(path: string, position: ReadingPosition, label: string, pageLabel?: string): void {
    this.entries = [
      {
        id: randomUUID(),
        path,
        label: label.slice(0, 200),
        position: { ...position },
        ...(pageLabel ? { pageLabel } : {}),
        createdAt: Date.now()
      },
      ...this.entries
    ].slice(0, BOOKMARK_LIMIT)
    this.save()
  }

  /** The bookmark at this spot of this file, if any. No disk check: called on every scroll save. */
  at(path: string, position: ReadingPosition): Bookmark | undefined {
    return this.entries.find((entry) => entry.path === path && sameSpot(entry.position, position))
  }

  get(id: string): Bookmark | undefined {
    return this.list().find((entry) => entry.id === id)
  }

  remove(id: string): void {
    this.entries = this.entries.filter((entry) => entry.id !== id)
    this.save()
  }

  /** Take over the page names this PDF has now. True when a bookmark changed. */
  setPageLabels(path: string, labels: string[]): boolean {
    let changed = false
    for (const entry of this.entries) {
      if (entry.path !== path || !entry.position.page) continue
      const label = labels[entry.position.page - 1] || undefined
      if (entry.pageLabel === label) continue
      entry.pageLabel = label
      changed = true
    }
    if (changed) this.save()
    return changed
  }

  private save(): void {
    try {
      writeFileSync(`${this.filePath}.tmp`, JSON.stringify(this.entries))
      renameSync(`${this.filePath}.tmp`, this.filePath)
    } catch (error) {
      console.warn('Could not save bookmarks:', error)
    }
  }
}
