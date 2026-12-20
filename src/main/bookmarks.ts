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
    // Files that were moved or deleted drop out, like recent files.
    const present = this.entries.filter((entry) => existsSync(entry.path))
    if (present.length !== this.entries.length) {
      this.entries = present
      this.save()
    }
    return this.entries.map((entry) => ({ ...entry, position: { ...entry.position } }))
  }

  add(path: string, position: ReadingPosition, label: string): void {
    this.entries = [
      {
        id: randomUUID(),
        path,
        label: label.slice(0, 200),
        position: { ...position },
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

  private save(): void {
    try {
      writeFileSync(`${this.filePath}.tmp`, JSON.stringify(this.entries))
      renameSync(`${this.filePath}.tmp`, this.filePath)
    } catch (error) {
      console.warn('Could not save bookmarks:', error)
    }
  }
}
