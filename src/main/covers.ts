import { createHash } from 'crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { join } from 'path'
import { normalizeCover, type Cover } from '../shared/cover'

/** Pins never age out of the recent files, so their covers need a bound of their own. */
const COVER_LIMIT = 60

const idOf = (path: string): string => createHash('sha256').update(path).digest('hex').slice(0, 32)

/**
 * Small covers of the recent files, one file each, named by the document's path and the time it
 * was last changed: a cover of an older version is not shown, and is deleted when it is found.
 */
export class Covers {
  /** Writes and deletions run one after another, so none sees another's half-done work. */
  private queue: Promise<unknown> = Promise.resolve()

  /** `paths`: the files that may have a cover now, most important first. */
  constructor(
    private dir: string,
    private paths: () => string[]
  ) {}

  async has(path: string): Promise<boolean> {
    try {
      await stat(join(this.dir, await this.name(path)))
      return true
    } catch {
      return false
    }
  }

  /** Whether the cover was kept: only the recent files have one. */
  save(path: string, cover: Cover): Promise<boolean> {
    return this.enqueue(async () => {
      const name = await this.name(path)
      if (!this.allowed().has(idOf(path))) return false
      await mkdir(this.dir, { recursive: true })
      const target = join(this.dir, name)
      await writeFile(`${target}.tmp`, JSON.stringify(cover))
      await rename(`${target}.tmp`, target)
      return this.clean((file) => file.startsWith(idOf(path)) && file !== name)
    })
  }

  remove(path: string): Promise<boolean> {
    return this.enqueue(() => this.clean((file) => file.startsWith(idOf(path))))
  }

  /** Delete what belongs to no recent file any more. */
  tidy(): Promise<boolean> {
    return this.enqueue(() => {
      const allowed = this.allowed()
      return this.clean((file) => !allowed.has(file.slice(0, 32)) || file.endsWith('.tmp'))
    })
  }

  /** The covers of these files, by path; a file without one is left out. */
  async read(paths: string[]): Promise<Record<string, Cover>> {
    const files = new Set(await readdir(this.dir).catch(() => []))
    const known = new Set([...files].map((file) => file.slice(0, 32)))
    const found = await Promise.all(
      paths.map(async (path) => {
        if (!known.has(idOf(path))) return null
        try {
          const name = await this.name(path)
          if (!files.has(name)) {
            void this.removeOld(path)
            return null
          }
          const cover = normalizeCover(JSON.parse(await readFile(join(this.dir, name), 'utf8')))
          return cover ? ([path, cover] as const) : null
        } catch {
          return null
        }
      })
    )
    return Object.fromEntries(found.filter((entry) => entry !== null))
  }

  /** The document has changed since: its old cover is of no use. */
  private removeOld(path: string): Promise<boolean> {
    return this.enqueue(async () => {
      const name = await this.name(path)
      return this.clean((file) => file.startsWith(idOf(path)) && file !== name)
    })
  }

  private async name(path: string): Promise<string> {
    return `${idOf(path)}-${Math.trunc((await stat(path)).mtimeMs)}.json`
  }

  private allowed(): Set<string> {
    return new Set(this.paths().slice(0, COVER_LIMIT).map(idOf))
  }

  private async clean(unwanted: (file: string) => boolean): Promise<boolean> {
    const files = await readdir(this.dir).catch(() => [])
    await Promise.all(
      files.filter(unwanted).map((file) => rm(join(this.dir, file), { force: true }))
    )
    return true
  }

  private enqueue(work: () => Promise<boolean>): Promise<boolean> {
    // A cover is a nicety: a full disk or a file gone meanwhile only means there is none.
    const done = this.queue.then(work).catch(() => false)
    this.queue = done
    return done
  }
}
