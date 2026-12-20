export interface Highlight {
  id: string
  /** The marked text, exactly as it reads in the document. */
  text: string
  /** Text just before and after it, to tell apart repeats of the same words. */
  prefix: string
  suffix: string
  createdAt: number
}

export const HIGHLIGHT_CONTEXT = 32
export const MAX_HIGHLIGHT_TEXT = 2000

export type NewHighlight = Pick<Highlight, 'text' | 'prefix' | 'suffix'>

export function normalizeNewHighlight(value: unknown): NewHighlight | null {
  if (!value || typeof value !== 'object') return null
  const { text, prefix, suffix } = value as Partial<NewHighlight>
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > MAX_HIGHLIGHT_TEXT ||
    typeof prefix !== 'string' ||
    typeof suffix !== 'string' ||
    prefix.length > HIGHLIGHT_CONTEXT ||
    suffix.length > HIGHLIGHT_CONTEXT
  )
    return null
  return { text, prefix, suffix }
}

export function normalizeHighlight(value: unknown): Highlight | null {
  const fields = normalizeNewHighlight(value)
  const saved = value as Partial<Highlight>
  if (
    !fields ||
    typeof saved.id !== 'string' ||
    !saved.id ||
    typeof saved.createdAt !== 'number' ||
    !Number.isFinite(saved.createdAt)
  )
    return null
  return { ...fields, id: saved.id, createdAt: saved.createdAt }
}

/** Where a highlight sits in the document's text: the occurrence whose surroundings match best. */
export function locateHighlight(content: string, highlight: NewHighlight): number {
  let best = -1
  let bestScore = -1
  for (
    let at = content.indexOf(highlight.text);
    at >= 0;
    at = content.indexOf(highlight.text, at + 1)
  ) {
    const before = content.slice(Math.max(0, at - highlight.prefix.length), at)
    const after = content.slice(
      at + highlight.text.length,
      at + highlight.text.length + highlight.suffix.length
    )
    const score = Number(before === highlight.prefix) + Number(after === highlight.suffix)
    if (score > bestScore) {
      best = at
      bestScore = score
    }
    if (score === 2) break
  }
  return best
}
