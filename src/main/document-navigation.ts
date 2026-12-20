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

  /** A new open replaces one still loading (a slow PDF or conversion), so it never waits. */
  async open(path: string, hash?: string): Promise<boolean> {
    if (this.busy) this.generation++
    this.busy = false
    return this.transition({ path, hash }, (target) => {
      const current = this.entries[this.index]
      if (current?.path === path && current.hash === hash) {
        this.entries[this.index] = target
        return
      }
      this.entries.splice(this.index + 1)
      this.entries.push(target)
      if (this.entries.length > HISTORY_LIMIT) this.entries.shift()
      this.index = this.entries.length - 1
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
