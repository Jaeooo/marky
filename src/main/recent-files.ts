import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { basename } from 'path'
import type { RecentEntry } from '../shared/recent-files'

const RECENT_LIMIT = 15

/** Main owns one history for every window. Pinned files never age out. */
export class RecentFiles {
  private entries: RecentEntry[] = []

  constructor(private filePath: string) {
    try {
      const saved: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
      if (!Array.isArray(saved)) return
      const seen = new Set<string>()
      for (const entry of saved) {
        if (
          !entry ||
          typeof entry.path !== 'string' ||
          !entry.path ||
          typeof entry.openedAt !== 'number' ||
          !Number.isFinite(entry.openedAt) ||
          entry.openedAt < 0 ||
          seen.has(entry.path)
        )
          continue
        seen.add(entry.path)
        this.entries.push({
          path: entry.path,
          name: typeof entry.name === 'string' ? entry.name : basename(entry.path),
          openedAt: entry.openedAt,
          // Existing recent.json files have no pinned field.
          pinned: entry.pinned === true
        })
      }
      this.sortAndLimit()
    } catch {
      // First run or damaged history: start with an empty list.
    }
  }

  list(): RecentEntry[] {
    // Hidden, not forgotten: an unplugged drive's files (and pins) come back with it.
    // Unpinned ones still age out past RECENT_LIMIT.
    return this.entries.filter((entry) => existsSync(entry.path)).map((entry) => ({ ...entry }))
  }

  /** Every remembered file, pinned ones first, also those not there now. */
  paths(): string[] {
    return this.entries.map((entry) => entry.path)
  }

  add(path: string): void {
    const pinned = this.entries.find((entry) => entry.path === path)?.pinned ?? false
    this.entries = [
      { path, name: basename(path), openedAt: Date.now(), pinned },
      ...this.entries.filter((entry) => entry.path !== path)
    ]
    this.save()
  }

  setPinned(path: string, pinned: boolean): void {
    const entry = this.entries.find((entry) => entry.path === path)
    if (!entry || entry.pinned === pinned) return
    entry.pinned = pinned
    this.save()
  }

  remove(path: string): void {
    this.entries = this.entries.filter((entry) => entry.path !== path)
    this.save()
  }

  clear(): void {
    this.entries = this.entries.filter((entry) => entry.pinned)
    this.save()
  }

  private sortAndLimit(): void {
    this.entries.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.openedAt - a.openedAt)
    let unpinned = 0
    this.entries = this.entries.filter((entry) => entry.pinned || ++unpinned <= RECENT_LIMIT)
  }

  private save(): void {
    this.sortAndLimit()
    this.persist()
  }

  private persist(): void {
    try {
      writeFileSync(`${this.filePath}.tmp`, JSON.stringify(this.entries, null, 2))
      renameSync(`${this.filePath}.tmp`, this.filePath)
    } catch (error) {
      console.warn('Could not save recent files:', error)
    }
  }
}
