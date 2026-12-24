import { randomUUID } from 'crypto'
import { readFileSync, renameSync, writeFileSync } from 'fs'
import {
  normalizeHighlight,
  type Highlight,
  type HighlightColor,
  type NewHighlight
} from '../shared/highlight'

const PER_FILE_LIMIT = 500

/** Highlights of every document, kept by file path. Main is the only writer. */
export class Highlights {
  private byPath = new Map<string, Highlight[]>()

  constructor(private filePath: string) {
    try {
      const saved: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return
      for (const [path, items] of Object.entries(saved)) {
        if (!Array.isArray(items)) continue
        const list = items.map(normalizeHighlight).filter((item) => item !== null)
        if (list.length) this.byPath.set(path, list.slice(-PER_FILE_LIMIT))
      }
    } catch {
      // First run or damaged file: start empty.
    }
  }

  list(path: string): Highlight[] {
    return (this.byPath.get(path) ?? []).map((item) => ({ ...item }))
  }

  add(path: string, fields: NewHighlight): void {
    const list = [
      ...(this.byPath.get(path) ?? []),
      { ...fields, id: randomUUID(), createdAt: Date.now() }
    ]
    this.byPath.set(path, list.slice(-PER_FILE_LIMIT))
    this.save()
  }

  setColor(path: string, id: string, color: HighlightColor): void {
    const list = this.byPath.get(path) ?? []
    const at = list.findIndex((item) => item.id === id)
    if (at < 0) return
    list[at] = normalizeHighlight({ ...list[at], color })!
    this.save()
  }

  remove(path: string, id: string): void {
    const list = (this.byPath.get(path) ?? []).filter((item) => item.id !== id)
    if (list.length) this.byPath.set(path, list)
    else this.byPath.delete(path)
    this.save()
  }

  private save(): void {
    try {
      writeFileSync(`${this.filePath}.tmp`, JSON.stringify(Object.fromEntries(this.byPath)))
      renameSync(`${this.filePath}.tmp`, this.filePath)
    } catch (error) {
      console.warn('Could not save highlights:', error)
    }
  }
}
