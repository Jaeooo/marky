import { readFileSync, renameSync, writeFileSync } from 'fs'
import { normalizeReadingPosition, type ReadingPosition } from '../shared/reading-position'

const POSITION_LIMIT = 500

/** Main owns the shared history; renderers never write competing copies to disk. */
export class ReadingPositions {
  private entries = new Map<string, ReadingPosition>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private dirty = false

  constructor(private filePath: string) {
    try {
      const saved = JSON.parse(readFileSync(filePath, 'utf8'))
      if (saved.version !== 1 || !Array.isArray(saved.entries)) return
      for (const entry of saved.entries.slice(-POSITION_LIMIT)) {
        const position = normalizeReadingPosition(entry?.position)
        if (typeof entry?.path === 'string' && position) this.entries.set(entry.path, position)
      }
    } catch {
      // First run or damaged history: open documents normally.
    }
  }

  get(path: string): ReadingPosition | undefined {
    const position = this.entries.get(path)
    return position ? { ...position } : undefined
  }

  set(path: string, position: ReadingPosition): void {
    this.entries.delete(path)
    this.entries.set(path, { ...position })
    if (this.entries.size > POSITION_LIMIT) this.entries.delete(this.entries.keys().next().value!)
    this.dirty = true
    // Throttle disk writes, including during a continuous scroll.
    this.timer ??= setTimeout(() => this.flush(), 500)
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.dirty) return
    try {
      const entries = Array.from(this.entries, ([path, position]) => ({ path, position }))
      writeFileSync(`${this.filePath}.tmp`, JSON.stringify({ version: 1, entries }))
      renameSync(`${this.filePath}.tmp`, this.filePath)
      this.dirty = false
    } catch (error) {
      console.warn('Could not save reading positions:', error)
    }
  }
}
