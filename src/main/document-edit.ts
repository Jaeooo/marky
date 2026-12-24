import { readFile, writeFile } from 'fs/promises'
import { applyEdit, undoEdit, type AgentEdit, type EditProblem } from '../shared/edits'
import { CODE_EXTENSIONS, MARKDOWN_EXTENSIONS } from './document-links'

const EDITABLE = new Set([...MARKDOWN_EXTENSIONS, ...Object.keys(CODE_EXTENSIONS)])

/** Whether answers can change this file: Markdown, plain text and source files. */
export const isEditable = (path: string): boolean =>
  EDITABLE.has(/\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? '')

// One at a time: two quick clicks must not both start from the same text.
let last: Promise<unknown> = Promise.resolve()

/** Applies edits to the file, or takes them back. Each edit then says how it went. */
export function changeDocument(path: string, edits: AgentEdit[], apply: boolean): Promise<void> {
  const run = async (): Promise<void> => {
    const done: { edit: AgentEdit; undo?: AgentEdit['undo'] }[] = []
    let text: string
    try {
      // Another encoding, such as EUC-KR, would be destroyed by saving it as UTF-8.
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path))
    } catch (error) {
      const problem = error instanceof TypeError ? 'encoding' : 'unsaved'
      for (const edit of edits) edit.problem = problem
      return
    }
    for (const edit of edits) {
      if (edit.applied === apply) continue
      const result: { text: string; undo?: AgentEdit['undo'] } | EditProblem = apply
        ? applyEdit(text, edit)
        : undoEdit(text, edit.undo!)
      if (typeof result === 'string') {
        edit.problem = result
        continue
      }
      text = result.text
      done.push({ edit, undo: result.undo })
    }
    if (!done.length) return
    try {
      await writeFile(path, text)
    } catch (error) {
      console.warn('Could not save the document:', error)
      for (const { edit } of done) edit.problem = 'unsaved'
      return
    }
    for (const { edit, undo } of done) {
      edit.applied = apply
      edit.undo = undo
      delete edit.problem
    }
  }
  const next = last.then(run)
  last = next.catch(() => {})
  return next
}
