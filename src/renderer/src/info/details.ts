/** Longest value shown of what a PDF says about itself: anything can be in there. */
const MAX_VALUE = 300

/** A PDF's own words as one plain line: no control characters, nothing that reorders text. */
export function plainValue(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = value
    .slice(0, MAX_VALUE * 10)
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const characters = [...text]
  return characters.length > MAX_VALUE
    ? `${characters.slice(0, MAX_VALUE).join('').trimEnd()}…`
    : text
}

export interface TextStats {
  words: number
  characters: number
  /** Without spaces. */
  letters: number
}

/** Chinese characters and kana, written without spaces, count each; the rest up to a space. */
const PIECE =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|[^\s\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]+/gu
/** A dash or a bullet on its own is not a word. */
const WORD = /[\p{L}\p{N}]/u

/** Counts a text given in pieces, such as paragraphs; line breaks count as nothing. */
export function countText(pieces: Iterable<string>): TextStats {
  let words = 0
  let characters = 0
  let letters = 0
  for (const piece of pieces) {
    // macOS may store Hangul in parts; a syllable is one character.
    const text = piece.normalize('NFC')
    for (const [part] of text.matchAll(PIECE)) if (WORD.test(part)) words++
    for (const character of text) {
      if (character === '\n' || character === '\r') continue
      characters++
      if (character.trim()) letters++
    }
  }
  return { words, characters, letters }
}

/** Lines as an editor numbers them, without the empty one after a last line break. */
export function countLines(text: string): number {
  if (!text) return 0
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0
  return breaks + (/[\r\n]$/.test(text) ? 0 : 1)
}

const PAPERS: [name: string, width: number, height: number][] = [
  ['A3', 297, 420],
  ['A4', 210, 297],
  ['A5', 148, 210],
  ['A6', 105, 148],
  ['B4', 257, 364],
  ['B5', 182, 257],
  ['Letter', 215.9, 279.4],
  ['Legal', 215.9, 355.6]
]

/** A page's size in millimetres from PDF points, with the paper's name when it is one. */
export function pageSize(
  width: number,
  height: number
): { width: number; height: number; paper?: string } {
  const [w, h] = [width, height].map((points) => (points * 25.4) / 72)
  const [short, long] = [Math.min(w, h), Math.max(w, h)]
  const paper = PAPERS.find(([, a, b]) => Math.abs(short - a) < 1.5 && Math.abs(long - b) < 1.5)
  return { width: Math.round(w), height: Math.round(h), paper: paper?.[0] }
}

/** "342.7 KB", in units of 1024 as Windows shows them. */
export function shortSize(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let unit = 0
  let value = bytes
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toLocaleString(locale, { maximumFractionDigits: value < 100 ? 1 : 0 })} ${units[unit]}`
}
