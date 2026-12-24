/** Why an edit could not be made or undone. */
export type EditProblem = 'missing' | 'repeated' | 'changed' | 'encoding' | 'unsaved'

/** A change to the document that an answer proposes. */
export interface AgentEdit {
  old: string
  new: string
  applied: boolean
  /** The last try to apply or undo it failed. */
  problem?: EditProblem
  /** What was written over what, and the text on both sides, to find the place again. */
  undo?: { was: string; written: string; before: string; after: string }
}

const OPEN = '<muni-edit>'
// Small models now and then leave out the <old> tag. No part reaches into another edit.
const TEXT = '((?:(?!</?muni-edit>)[^])*?)'
const EDIT = new RegExp(
  `<muni-edit>\\s*(?:<old>)?\\n?${TEXT}\\n?</old>\\s*<new>\\n?${TEXT}\\n?</new>\\s*</muni-edit>`,
  'g'
)
const BROKEN = /<muni-edit>(?:(?!<muni-edit>)[^])*?<\/muni-edit>/g

/** An answer's text and edits in order. */
export function splitEdits(text: string): {
  parts: (string | { old: string; new: string })[]
  /** It ends in an edit that is not complete. */
  writing: boolean
  /** An edit was left out because its form is wrong. */
  broken: boolean
} {
  const parts: (string | { old: string; new: string })[] = []
  let from = 0
  let broken = false
  const addText = (part: string): void => {
    const clean = part.replace(BROKEN, '')
    if (clean !== part) broken = true
    if (clean.trim()) parts.push(clean)
  }
  for (const match of text.matchAll(EDIT)) {
    addText(text.slice(from, match.index))
    parts.push({ old: match[1], new: match[2] })
    from = match.index + match[0].length
  }
  let rest = text.slice(from).replace(BROKEN, () => {
    broken = true
    return ''
  })
  const open = rest.indexOf(OPEN)
  const tag = rest.lastIndexOf('<')
  if (open >= 0) rest = rest.slice(0, open)
  else if (tag >= 0 && OPEN.startsWith(rest.slice(tag))) rest = rest.slice(0, tag)
  addText(rest)
  return { parts, writing: open >= 0, broken }
}

const CONTEXT = 60

/** Makes an edit in a document's text, whose old part must be there exactly once. */
export function applyEdit(
  text: string,
  edit: { old: string; new: string }
): { text: string; undo: NonNullable<AgentEdit['undo']> } | EditProblem {
  // Only an empty document has a place for text without anything to replace.
  if (!edit.old && text.trim()) return 'missing'
  // The model writes \n; the file may have \r\n.
  const lines = edit.old.split(/\r?\n/).map((line) => line.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'))
  const found = edit.old ? [...text.matchAll(new RegExp(lines.join('\\r?\\n'), 'g'))] : []
  if (edit.old && !found.length) return 'missing'
  if (found.length > 1) return 'repeated'
  const was = found[0]?.[0] ?? text
  const at = found[0]?.index ?? 0
  const written = edit.new.replace(/\r?\n/g, text.includes('\r\n') ? '\r\n' : '\n')
  const end = at + was.length
  return {
    text: text.slice(0, at) + written + text.slice(end),
    undo: {
      was,
      written,
      before: text.slice(Math.max(0, at - CONTEXT), at),
      after: text.slice(end, end + CONTEXT)
    }
  }
}

/** Takes an edit back, unless its place has changed since. */
export function undoEdit(
  text: string,
  { was, written, before, after }: NonNullable<AgentEdit['undo']>
): { text: string } | EditProblem {
  const only = (part: string): number => {
    const at = text.indexOf(part)
    return part && at === text.lastIndexOf(part) ? at : -1
  }
  const around = only(before + written + after)
  // The text beside it may be another edit's by now.
  const at = around >= 0 ? around + before.length : only(written)
  if (at < 0) return 'changed'
  return { text: text.slice(0, at) + was + text.slice(at + written.length) }
}

export interface DiffPart {
  kind: 'same' | 'old' | 'new'
  text: string
}

/** What changed between two texts, word by word. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const words = (text: string): string[] =>
    text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []
  const a = words(before)
  const b = words(after)
  const parts: DiffPart[] = []
  const add = (kind: DiffPart['kind'], text: string): void => {
    const last = parts[parts.length - 1]
    if (last?.kind === kind) last.text += text
    else if (text) parts.push({ kind, text })
  }
  // shortcut: past about a page on each side, one block replaces the other.
  if (a.length * b.length > 1_000_000) {
    add('old', before)
    add('new', after)
    return parts
  }
  // Longest common run of words from each pair of positions on.
  const width = b.length + 1
  const common = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      common[i * width + j] =
        a[i] === b[j]
          ? common[(i + 1) * width + j + 1] + 1
          : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      add('same', a[i++])
      j++
    } else if (
      j === b.length ||
      (i < a.length && common[(i + 1) * width + j] >= common[i * width + j + 1])
    )
      add('old', a[i++])
    else add('new', b[j++])
  }
  return parts
}
