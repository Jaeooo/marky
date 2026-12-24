import type { NavigationDirection, NavigationState } from '../shared/navigation'
import type { ReadingPosition } from '../shared/reading-position'

export interface NavigationTarget {
  path: string
  hash?: string
  position?: ReadingPosition
}

type LoadDocument = (
  target: NavigationTarget,
  isCurrent: () => boolean
) => Promise<{ position?: ReadingPosition } | null>

const HISTORY_LIMIT = 100
const copy = (entry: NavigationTarget): NavigationTarget => ({
  ...entry,
  position: entry.position ? { ...entry.position } : undefined
})

/** Each window owns its route history; only reading positions persist across runs. */
export class DocumentNavigation {
  private entries: NavigationTarget[] = []
  private index = -1
  private busy = false
  private generation = 0

  constructor(
    private load: LoadDocument,
    private changed: (state: NavigationState) => void
  ) {}

  get loading(): boolean {
    return this.busy
  }

  get state(): NavigationState {
    return {
      canGoBack: !this.busy && this.index > 0,
      canGoForward: !this.busy && this.index < this.entries.length - 1
    }
  }

  updatePosition(path: string, position: ReadingPosition): void {
    const current = this.entries[this.index]
    if (current?.path === path) current.position = { ...position }
  }

  /** The reader goes somewhere else in the open document: back returns to `from`. */
  jump(path: string, from: ReadingPosition): void {
    if (this.busy || this.entries[this.index]?.path !== path) return
    this.updatePosition(path, from)
    // Until the reader arrives and the new place is saved.
    this.push({ path, position: { ...from } })
    this.changed(this.state)
  }

  /**
   * A new open replaces one still loading (a slow PDF or conversion), so it never waits.
   * With a position it is a place to go to, even in the document already open.
   */
  async open(path: string, hash?: string, position?: ReadingPosition): Promise<boolean> {
    if (this.busy) this.generation++
    this.busy = false
    return this.transition({ path, hash, position }, (target) => {
      const current = this.entries[this.index]
      if (current?.path === path && current.hash === hash && !position) {
        this.entries[this.index] = target
        return
      }
      this.push(target)
    })
  }

  async move(direction: NavigationDirection): Promise<boolean> {
    const index = this.index + (direction === 'back' ? -1 : 1)
    const target = this.entries[index]
    if (!target) return false
    return this.transition(copy(target), () => {
      this.index = index
    })
  }

  private push(target: NavigationTarget): void {
    this.entries.splice(this.index + 1)
    this.entries.push(target)
    if (this.entries.length > HISTORY_LIMIT) this.entries.shift()
    this.index = this.entries.length - 1
  }

  clear(): void {
    this.generation++
    this.entries = []
    this.index = -1
    this.busy = false
    this.changed(this.state)
  }

  private async transition(
    target: NavigationTarget,
    commit: (target: NavigationTarget) => void
  ): Promise<boolean> {
    if (this.busy) return false
    const generation = this.generation
    const isCurrent = (): boolean => generation === this.generation
    this.busy = true
    this.changed(this.state)
    try {
      const loaded = await this.load(copy(target), isCurrent)
      if (!loaded || !isCurrent()) return false
      commit({ ...target, position: loaded.position ? { ...loaded.position } : undefined })
      return true
    } finally {
      if (isCurrent()) {
        this.busy = false
        this.changed(this.state)
      }
    }
  }
}
