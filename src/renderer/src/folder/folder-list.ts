import type { FolderEntry, FolderMatch } from '../../../shared/folder'

/** What was read of each folder. `null`: unreadable. Missing: not read yet. */
export type Listing = ReadonlyMap<string, FolderEntry[] | null>

/** The folders whose content is on screen: the root and the expanded folders that are listed. */
export function shownFolders(root: string, open: ReadonlySet<string>, listing: Listing): string[] {
  const below = (dir: string): string[] => [
    dir,
    ...(listing.get(dir) ?? [])
      .filter((entry) => entry.directory && open.has(entry.path))
      .flatMap((entry) => below(entry.path))
  ]
  return below(root)
}

/** The listing with one folder read again; the same object when nothing in it changed. */
export function withEntries(listing: Listing, dir: string, entries: FolderEntry[] | null): Listing {
  const before = listing.get(dir)
  const same =
    before === entries ||
    (before &&
      entries &&
      before.length === entries.length &&
      before.every(
        (entry, i) =>
          entry.path === entries[i].path &&
          entry.directory === entries[i].directory &&
          entry.modified === entries[i].modified
      ))
  return same ? listing : new Map(listing).set(dir, entries)
}

/** A match in a document's text joins the results, or replaces the one its file name gave. */
export function addMatch(matches: FolderMatch[], match: FolderMatch): FolderMatch[] {
  const at = matches.findIndex(({ path }) => path === match.path)
  return at < 0 ? [...matches, match] : matches.with(at, match)
}

/**
 * Writes a file's date for the list: the time for today, else the day, with the year when it
 * is another. Made once for a whole list, as the formats are slow to make.
 */
export function shortDates(language: string, now = new Date()): (time: number) => string {
  const format = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat(language, options)
  const clock = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const day = format({ month: 'numeric', day: 'numeric' })
  const older = format({ year: '2-digit', month: 'numeric', day: 'numeric' })
  return (time) => {
    const date = new Date(time)
    if (date.getFullYear() !== now.getFullYear()) return older.format(date)
    const today = date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
    return (today ? clock : day).format(date)
  }
}
