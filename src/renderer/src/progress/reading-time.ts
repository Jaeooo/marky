/** Silent reading of English non-fiction: Brysbaert (2019), a review of 190 studies. */
const WORDS_PER_MINUTE = 238
/**
 * Silent reading of Korean: 202.3 words a minute in sentences of 18.9 letters and 6.5 words,
 * so 588 letters: Rhiu et al. (2017). Also used for Chinese characters and kana.
 */
const CHARACTERS_PER_MINUTE = 590

/** A document that takes less is short: nothing is shown for it. */
export const LONG_MINUTES = 5

/** Hangul, Chinese characters and kana: read one by one, with or without spaces. */
const isCharacter = (code: number): boolean =>
  (code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3041 && code <= 0x9fff)
/** Letters and digits of the scripts that put spaces between words, and the apostrophe. */
const isLetter = (code: number): boolean =>
  (code >= 0x61 && code <= 0x7a) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0xc0 && code < 0x2000) ||
  code === 0x27 ||
  code === 0x2019

/** How long a text takes to read. */
export function readingMinutes(text: string): number {
  let characters = 0
  let words = 0
  let inWord = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const letter = isLetter(code)
    if (letter && !inWord) words++
    else if (!letter && isCharacter(code)) characters++
    inWord = letter
  }
  return characters / CHARACTERS_PER_MINUTE + words / WORDS_PER_MINUTE
}

const stepOf = (minutes: number): number => (minutes < 10 ? 1 : minutes < 60 ? 5 : 30)

/**
 * Minutes left as they are shown: every minute below 10, then every 5, from an hour on every
 * 30. What is shown stays until the time has clearly left it, so that a little scrolling to
 * and fro does not flip the number.
 */
export function shownMinutes(left: number, shown?: number): number {
  const step = stepOf(left)
  if (shown && Math.abs(left - shown) < Math.min(step, stepOf(shown)) * 0.75) return shown
  return Math.max(1, Math.round(left / step) * step)
}

/** The percentage as it is shown: 100 only at the very end. */
export const shownPercent = (part: number): number =>
  part >= 1 ? 100 : Math.min(99, Math.round(part * 100))

/** How far the scroll is, from 0 to 1; undefined where everything is in view. */
export function scrolledPart(area: {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}): number | undefined {
  const room = area.scrollHeight - area.clientHeight
  if (room <= 1) return undefined
  // The end of a scroll is often a fraction of a pixel short of it.
  return area.scrollTop >= room - 2 ? 1 : Math.max(0, area.scrollTop / room)
}

/**
 * Where the reader is, from the document's top. It moves from the top of the window to its
 * bottom on the way through the document, so the start is 0 and the end is the end.
 */
export const readingLine = (scrollTop: number, clientHeight: number, part: number): number =>
  scrollTop + clientHeight * part

/** Blocks of a document from top to bottom: `at[i]` has the sum of all before it. */
export interface Blocks {
  tops: number[]
  bottoms: number[]
  minutes: number[]
  before: number[]
  total: number
}

export function sumBlocks(tops: number[], bottoms: number[], minutes: number[]): Blocks {
  let total = 0
  const before = minutes.map((value) => (total += value) - value)
  return { tops, bottoms, minutes, before, total }
}

/** Minutes of the text above a line. */
export function minutesAbove({ tops, bottoms, minutes, before }: Blocks, y: number): number {
  let low = 0
  let high = tops.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (tops[middle] <= y) low = middle
    else high = middle - 1
  }
  if (!tops.length || y <= tops[low]) return before[low] ?? 0
  const height = bottoms[low] - tops[low]
  return before[low] + minutes[low] * (height > 0 ? Math.min(1, (y - tops[low]) / height) : 1)
}

/** Up to this many pages of a PDF are read to know how long the others take. */
const MAX_SAMPLES = 40

/** Pages to read, spread evenly over the document. */
export function samplePages(pages: number): number[] {
  const count = Math.min(pages, MAX_SAMPLES)
  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * pages) / count) + 1)
}
