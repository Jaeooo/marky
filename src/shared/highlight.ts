export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]

export const isHighlightColor = (value: unknown): value is HighlightColor =>
  HIGHLIGHT_COLORS.includes(value as HighlightColor)

export interface Highlight {
  id: string
  /** The marked text, exactly as it reads in the document. */
  text: string
  /** Text just before and after it, to tell apart repeats of the same words. */
  prefix: string
  suffix: string
  /** The PDF page it is on; its text and surroundings are that page's. */
  page?: number
  /** The PDF's own name for that page. Main adds it to the list; it is not saved. */
  pageLabel?: string
  /** Where it began in the text when it was made, to list highlights in reading order. */
  start?: number
  /** Absent for yellow, the only color there was at first. */
  color?: HighlightColor
  createdAt: number
}

export const HIGHLIGHT_CONTEXT = 32
export const MAX_HIGHLIGHT_TEXT = 10_000

export const colorOf = (highlight: Pick<Highlight, 'color'>): HighlightColor =>
  highlight.color ?? 'yellow'

export type NewHighlight = Omit<Highlight, 'id' | 'createdAt' | 'pageLabel'>

export function normalizeNewHighlight(value: unknown): NewHighlight | null {
  if (!value || typeof value !== 'object') return null
  const { text, prefix, suffix, page, start, color } = value as Partial<NewHighlight>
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
  return {
    text,
    prefix,
    suffix,
    ...(Number.isSafeInteger(page) && page! > 0 ? { page } : {}),
    ...(Number.isSafeInteger(start) && start! >= 0 ? { start } : {}),
    ...(isHighlightColor(color) && color !== 'yellow' ? { color } : {})
  }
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

/** Reading order. */
export const byPlace = (a: Highlight, b: Highlight): number =>
  (a.page ?? 0) - (b.page ?? 0) || (a.start ?? 0) - (b.start ?? 0) || a.createdAt - b.createdAt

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
