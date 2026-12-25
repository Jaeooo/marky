import { watch, type FSWatcher } from 'fs'
import { basename, dirname, join } from 'path'
import type { FolderChange, FolderSort } from '../shared/folder'

/** A burst (git checkout, unzip) is told once it pauses this long, */
const QUIET_MS = 200
/** or, while it goes on, this often. */
const MAX_WAIT_MS = 2000

/**
 * Tells when the folders one sidebar shows change on disk: the root and the expanded
 * folders, one level each.
 *
 * Each folder has a watch of its own, except on Windows. There an open watch below a folder
 * keeps that folder from being renamed or moved, so expanded folders are covered by one
 * recursive watch on the root instead: a single handle, with nothing read in advance, whose
 * events from folders not shown are dropped.
 */
export class FolderWatch {
  private root = ''
  private shown = new Set<string>()
  private sort: FolderSort = 'name'
  private watching = true
  /** By folder; the recursive one by the root and `*`, which no Windows name has. */
  private readonly watchers = new Map<string, FSWatcher>()
  private readonly changed = new Set<string>()
  /** Watched folders that may have been replaced: their watch still holds the old one. */
  private readonly replaced = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private burstStart = 0

  constructor(
    private readonly notify: (change: FolderChange) => void,
    private readonly oneHandle = process.platform === 'win32'
  ) {}

  /** Watch these folders, the root first, instead of the ones before. False when one can't be. */
  show(dirs: string[], sort: FolderSort): boolean {
    this.root = dirs[0] ?? ''
    this.shown = new Set(dirs)
    this.sort = sort
    this.open()
    return this.watching
  }

  /** Look again now, whatever the watches said: some network drives never tell. */
  recheck(): void {
    if (!this.root) return
    // Windows says nothing when the root is moved, and its watch goes with the old folder.
    for (const key of [...this.watchers.keys()]) this.drop(key)
    this.open()
    for (const dir of this.shown) this.changed.add(dir)
    this.flush()
  }

  close(): void {
    this.show([], 'name')
    clearTimeout(this.timer)
  }

  private open(): void {
    const recursive = this.oneHandle && this.shown.size > 1
    const wanted = new Map(
      recursive ? [[`${this.root}*`, this.root]] : [...this.shown].map((dir) => [dir, dir])
    )
    this.watching = true
    // The new ones first, so that no moment is unwatched.
    for (const [key, dir] of wanted) {
      if (this.watchers.has(key)) continue
      try {
        const watcher = watch(dir, { recursive }, (type, name) => this.onEvent(dir, type, name))
        // Windows, when the folder is deleted or its drive goes away. Not opened again at
        // once, as that could fail the same way for ever; `show` and `recheck` do it.
        watcher.on('error', () => {
          this.drop(key)
          this.watching = false
          this.shown.forEach((shown) => this.mark(shown))
        })
        this.watchers.set(key, watcher)
      } catch (error) {
        // An expanded folder that is just gone leaves the list with its parent's update.
        if (dir === this.root || (error as NodeJS.ErrnoException).code !== 'ENOENT')
          this.watching = false
      }
    }
    for (const key of [...this.watchers.keys()]) if (!wanted.has(key)) this.drop(key)
  }

  private drop(key: string): void {
    this.watchers.get(key)?.close()
    this.watchers.delete(key)
  }

  private onEvent(dir: string, type: string, name: string | null): void {
    // No name: more happened than the system could keep.
    if (name === null) return this.shown.forEach((shown) => this.mark(shown))
    const path = join(dir, name)
    const parent = dirname(path)
    // A folder's own end arrives under its own name.
    if (type === 'rename' && name === basename(dir)) this.replaced.add(dir)
    // Hidden entries aren't listed, and a file's new content only moves it in the date order.
    else if (basename(name).startsWith('.') || (type === 'change' && this.sort === 'name')) return
    if (type === 'rename' && this.shown.has(path)) {
      this.replaced.add(path)
      this.mark(path)
    }
    this.mark(parent)
    // An entry added or removed is also a change of the folder, which may move up in its parent.
    if (this.sort === 'date') this.mark(dirname(parent))
  }

  private mark(dir: string): void {
    if (!this.shown.has(dir)) return
    const now = Date.now()
    if (this.changed.size === 0) this.burstStart = now
    this.changed.add(dir)
    clearTimeout(this.timer)
    const wait = Math.min(QUIET_MS, this.burstStart + MAX_WAIT_MS - now)
    this.timer = setTimeout(() => this.flush(), Math.max(0, wait))
  }

  private flush(): void {
    clearTimeout(this.timer)
    if (this.replaced.size) {
      this.replaced.forEach((dir) => this.drop(dir))
      this.replaced.clear()
      this.open()
    }
    const dirs = [...this.changed].filter((dir) => this.shown.has(dir))
    this.changed.clear()
    if (dirs.length) this.notify({ dirs, watching: this.watching })
  }
}
