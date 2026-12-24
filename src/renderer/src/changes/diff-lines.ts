/** Lines `start` to `end` (not included) of the new text; none when text was only removed. */
export interface Change {
  start: number
  end: number
  /** The lines of the old text that stood there. */
  oldStart: number
  oldEnd: number
}

export type ChangeKind = 'added' | 'changed' | 'removed'

export const kindOf = ({ start, end, oldStart, oldEnd }: Change): ChangeKind =>
  start === end ? 'removed' : oldStart === oldEnd ? 'added' : 'changed'

/** Past this many differences the text was rewritten: finding what is alike takes too long. */
const MAX_DIFFERENCES = 1500

/** Myers' shortest edit script, as the lines that both have: pairs of [old, new]. */
function commonLines(before: Int32Array, after: Int32Array): [number, number][] | null {
  const n = before.length
  const m = after.length
  const limit = Math.min(MAX_DIFFERENCES, n + m)
  const offset = limit + 1
  const reach = new Int32Array(2 * offset + 1)
  const steps: Int32Array[] = []
  for (let d = 0; d <= limit; d++) {
    // Only what this step can read is kept, for the way back.
    steps.push(reach.slice(offset - d - 1, offset + d + 2))
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1])
      let x = down ? reach[offset + k + 1] : reach[offset + k - 1] + 1
      while (x < n && x - k < m && before[x] === after[x - k]) x++
      reach[offset + k] = x
      if (x < n || x - k < m) continue

      const pairs: [number, number][] = []
      let y = m
      x = n
      for (let step = d; step >= 0; step--) {
        const row = steps[step]
        const at = (diagonal: number): number => row[diagonal + step + 1]
        const line = x - y
        const from =
          line === -step || (line !== step && at(line - 1) < at(line + 1)) ? line + 1 : line - 1
        const startX = step ? at(from) : 0
        const startY = step ? startX - from : 0
        while (x > startX && y > startY) pairs.push([--x, --y])
        x = startX
        y = startY
      }
      return pairs.reverse()
    }
  }
  return null
}

const isBlank = (lines: string[], start: number, end: number): boolean => {
  for (let i = start; i < end; i++) if (lines[i].trim()) return false
  return true
}

/** Every difference between two texts, in lines counted from 0. */
export function allChanges(before: string[], after: string[]): Change[] {
  let head = 0
  const shorter = Math.min(before.length, after.length)
  while (head < shorter && before[head] === after[head]) head++
  let tail = 0
  while (
    tail < shorter - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++

  const ids = new Map<string, number>()
  const number = (lines: string[]): Int32Array =>
    Int32Array.from(lines.slice(head, lines.length - tail), (line) => {
      // Spaces at the end and the kind of line break cannot be seen.
      const text = line.trimEnd()
      if (!ids.has(text)) ids.set(text, ids.size)
      return ids.get(text)!
    })
  const pairs = commonLines(number(before), number(after)) ?? []
  pairs.push([before.length - tail - head, after.length - tail - head])

  const changes: Change[] = []
  let oldAt = head
  let newAt = head
  for (const [oldLine, newLine] of pairs) {
    const change = { start: newAt, end: newLine + head, oldStart: oldAt, oldEnd: oldLine + head }
    if (change.start < change.end || change.oldStart < change.oldEnd) changes.push(change)
    oldAt = change.oldEnd + 1
    newAt = change.end + 1
  }
  return changes
}

/**
 * What a reader sees as changed. Blank lines do not count: changes
 * of one kind with nothing else between them are one.
 */
export function diffLines(before: string[], after: string[]): Change[] {
  const changes: Change[] = []
  for (const change of allChanges(before, after)) {
    while (change.start < change.end && !after[change.start].trim()) change.start++
    while (change.end > change.start && !after[change.end - 1].trim()) change.end--
    while (change.oldStart < change.oldEnd && !before[change.oldStart].trim()) change.oldStart++
    while (change.oldEnd > change.oldStart && !before[change.oldEnd - 1].trim()) change.oldEnd--
    if (change.start === change.end && change.oldStart === change.oldEnd) continue
    const last = changes.at(-1)
    if (last && kindOf(last) === kindOf(change) && isBlank(after, last.end, change.start)) {
      last.end = change.end
      last.oldEnd = change.oldEnd
    } else changes.push(change)
  }
  return changes
}

/** Where a line of the old text is in the new one, from `allChanges`; a removed line gives its place. */
export function newLineOf(changes: Change[], line: number): number {
  let shift = 0
  for (const { start, end, oldStart, oldEnd } of changes) {
    if (line < oldStart) break
    if (line < oldEnd) return Math.min(start + line - oldStart, Math.max(start, end - 1))
    shift = end - oldEnd
  }
  return line + shift
}

/** The part of a line that is new, in whole words; null when most of the line is. */
export function changedPart(before: string, after: string): { start: number; end: number } | null {
  const shorter = Math.min(before.length, after.length)
  let start = 0
  while (start < shorter && before[start] === after[start]) start++
  let tail = 0
  while (
    tail < shorter - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++
  let end = after.length - tail
  if (start === end) return null
  // A number such as 3.8 is one word.
  const inWord = (at: number): boolean =>
    /^([\p{L}\p{N}_]{2}|\d[.,]|[.,]\d)$/u.test(after.slice(Math.max(0, at - 1), at + 1))
  while (inWord(start)) start--
  while (inWord(end)) end++
  while (start < end && /\s/.test(after[start])) start++
  while (end > start && /\s/.test(after[end - 1])) end--
  return end > start && end - start <= after.trim().length * 0.6 ? { start, end } : null
}
