import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'

/** The files open in tabs, kept on disk so the next start opens them again. */
export class OpenTabs {
  private written = ''

  constructor(private filePath: string) {}

  /** The tabs of the last run whose files still exist, and which of them was in front. */
  read(): { paths: string[]; active: number } {
    try {
      const saved = JSON.parse(readFileSync(this.filePath, 'utf8'))
      const all: unknown[] = Array.isArray(saved.paths) ? saved.paths : []
      const paths = all.filter((p): p is string => typeof p === 'string' && existsSync(p))
      return { paths, active: Math.max(0, paths.indexOf(all[saved.active] as string)) }
    } catch {
      return { paths: [], active: 0 } // First run or a damaged file.
    }
  }

  save(paths: string[], active: number): void {
    const text = JSON.stringify({ paths, active })
    if (text === this.written) return
    try {
      writeFileSync(`${this.filePath}.tmp`, text)
      renameSync(`${this.filePath}.tmp`, this.filePath)
      this.written = text
    } catch (error) {
      console.warn('Could not save the open tabs:', error)
    }
  }
}
