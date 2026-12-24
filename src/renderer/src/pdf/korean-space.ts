/**
 * Whether a space belongs where a line of Korean ends. The line itself does not say: Korean
 * is broken inside a word as often as between two, and pdf.js drops a space at a line's end.
 */

const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/
/** What only the rest of a word starts a line with: particles and endings. */
const REST =
  /^(?:[은는을를의와과도만]|에|에서|에게|에는|에도|으로|로|로는|로서|로써|으로는|으로서|으로써|까지|까지는|부터|부터는|마다|처럼|보다|보다는|이나|이며|이고|이다|이라는|라는|라고|하고|하며|하여|하는|하는데|하기|하지|한다|합니다|했다|했고|했습니다|하면|하면서|하도록|해서|되는|되며|되고|되어|된다|됩니다|되면|되지|되었다|되었습니다|입니다|입니까|습니다|습니까|니다|니까|세요|어요|아요|지만|지는|지도|는데|면서|면|며|고|거나|던|들|들이|들은|들을|들의|적인|적으로|었다|았다|였다|었습니다|았습니다|였습니다|다|게|기|지|서|서는|록|쯤|가|[어아여](?:지|집|진|져|졌)[가-힣]*)$/
/** How a complete word often ends. Verbs before a noun end in ㄴ or ㄹ: see `endsInNL`. */
const ENDING = /[이가를에의와과로도만고며면서게지다요해어아여된씩들때것수등및중후전음기]$/
/** More syllables than this are hardly one word. */
const LONG_WORD = 5
const SHORT_WORDS =
  /^[이그저한두둘세네번및등수것때중후전더잘안못또각곧매총약첫온새할될올볼된본쓴각별꼭좀줄뒤앞위곳날글말값쪽장절]$/

/** A word without the punctuation around it. */
export const wordKey = (word: string): string =>
  word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()

/** A line end: the last word before it, and the first after it. */
export type WordBreak = [before: string, after: string]

export interface KoreanText {
  /** Words that stand whole inside a line. */
  words: ReadonlySet<string>
  /** Lines end between words only. */
  wholeWords: boolean
}

export const isKorean = (text: string): boolean => HANGUL.test(text)

/** The letters at the line's end, and those at the start of the next, without "(1)" or "[2]". */
const pieces = ([before, after]: WordBreak): [string, string] => [
  /[\p{L}\p{N}]+$/u.exec(wordKey(before))?.[0] ?? '',
  /^[\p{L}\p{N}]+/u.exec(wordKey(after))?.[0] ?? ''
]

function inWord(at: WordBreak, words: ReadonlySet<string>): boolean {
  const [start, rest] = pieces(at)
  if (words.has(start + rest) || REST.test(rest)) return true
  if (start.endsWith('때') && /^문[에이입인]/.test(rest)) return true
  // "번/역하여" where the page has "번역은".
  const stem = start + rest.slice(0, 1)
  return stem.length > 1 && [...words].some((word) => word.startsWith(stem))
}

export function readKorean(words: ReadonlySet<string>, breaks: WordBreak[]): KoreanText {
  const korean = breaks.filter(([a, b]) => HANGUL.test(a.slice(-1)) && HANGUL.test(b[0]))
  const inside = korean.filter((at) => inWord(at, words)).length
  return { words, wholeWords: korean.length >= 8 && inside / korean.length < 0.1 }
}

/** The last syllable ends in ㄴ or ㄹ. */
const endsInNL = (word: string): boolean =>
  [4, 8].includes((word.charCodeAt(word.length - 1) - 0xac00) % 28)

export function koreanSpace(before: string, after: string, text: KoreanText): boolean {
  const a = before.slice(-1)
  const b = after[0]
  if (/[([{<‘“「『《〈·~/-]/.test(a) || /[)\]}>’”」』》〉·~/,.!?:;%-]/.test(b)) return false
  if (/[,;:!?…]/.test(a) || (a === '.' && !/\d/.test(b))) return true
  if (text.wholeWords) return true
  if (inWord([before, after], text.words)) return false
  if (b === '(' || /\d/.test(a)) return b !== '(' && !HANGUL.test(b)
  if (!HANGUL.test(a) || !HANGUL.test(b)) return true
  const [start, rest] = pieces([before, after])
  if (text.words.has(start) && text.words.has(rest)) return true
  if (start.length === 1) return SHORT_WORDS.test(start)
  return start.length + rest.length > LONG_WORD || ENDING.test(start) || endsInNL(start)
}
