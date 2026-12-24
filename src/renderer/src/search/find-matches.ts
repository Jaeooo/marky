export interface TextMatch {
  start: number
  end: number
}

export interface MatchOptions {
  matchCase: boolean
  wholeWord: boolean
}

// Han and kana are written without spaces, so there every place may begin or end a word.
const LETTER =
  '(?![\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー])[\\p{L}\\p{N}\\p{M}_]'
const STARTS_WITH_LETTER = new RegExp(`^${LETTER}`, 'u')
const ENDS_WITH_LETTER = new RegExp(`${LETTER}$`, 'u')
// Longer than any Korean particle, also when its syllables are split into their letters.
const REST_OF_WORD = new RegExp(`(?:${LETTER}){0,24}`, 'uy')

// Korean particles, and the forms of 이다 that are written onto a noun. Some depend on whether
// the syllable before them ends in a consonant: that tells 가을 (autumn) from 가 + 을.
const MORE = '(?:은|는|도|만|의|이|가|을|를|부터|까지|라도|뿐)?'
const ANY =
  `의|도|이다|이며|이고|이지만|이었다|이었습니다|입니다|(?:에|에서|에게|에게서|께|께서|한테|한테서|` +
  `까지|부터|마다|조차|마저|밖에|보다|처럼|만큼|대로|뿐|만|하고)${MORE}`
const AFTER_CONSONANT = `은|이|을|이나|이란|이라|이라고|이라는|이랑|(?:과|으로|으로서|으로써)${MORE}`
const AFTER_VOWEL = `는|가|를|라고|라는|였다|였습니다|랑|와${MORE}`
const RO = `(?:로|로서|로써)${MORE}`
const whole = (...parts: string[]): RegExp => new RegExp(`^(?:${parts.join('|')})$`)
const PARTICLE_AFTER_CONSONANT = whole(ANY, AFTER_CONSONANT)
const PARTICLE_AFTER_RIEUL = whole(ANY, AFTER_CONSONANT, RO)
const PARTICLE_AFTER_VOWEL = whole(ANY, AFTER_VOWEL, RO)
const PARTICLE = whole(ANY, AFTER_CONSONANT, AFTER_VOWEL, RO)

function particleAfter(syllable: string): RegExp {
  const code = syllable.charCodeAt(0) - 0xac00
  if (!(code >= 0 && code < 11172)) return PARTICLE
  const final = code % 28
  return final === 0
    ? PARTICLE_AFTER_VOWEL
    : final === 8
      ? PARTICLE_AFTER_RIEUL
      : PARTICLE_AFTER_CONSONANT
}

/**
 * Whether a match is a word of its own: no letter or digit joins it on either side, except a
 * Korean particle behind it (간격 is found in 간격은 and 간격에서, not in 간격표 or 줄간격).
 * The text may be decomposed, as PDF.js's is.
 */
export function isWholeWord(text: string, start: number, end: number): boolean {
  const match = text.slice(start, end)
  if (
    STARTS_WITH_LETTER.test(match) &&
    ENDS_WITH_LETTER.test(text.slice(Math.max(0, start - 2), start))
  )
    return false
  if (!ENDS_WITH_LETTER.test(match)) return true
  REST_OF_WORD.lastIndex = end
  const rest = REST_OF_WORD.exec(text)![0].normalize('NFC')
  return !rest || particleAfter(match.slice(-3).normalize('NFC').slice(-1)).test(rest)
}

/** Literal search. Regex offsets preserve the original UTF-16 positions. */
export function findTextMatches(
  text: string,
  query: string,
  { matchCase, wholeWord }: MatchOptions = { matchCase: false, wholeWord: false }
): TextMatch[] {
  if (!query.trim()) return []
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu')
  const matches = Array.from(text.matchAll(pattern), (match) => ({
    start: match.index!,
    end: match.index! + match[0].length
  }))
  return wholeWord ? matches.filter(({ start, end }) => isWholeWord(text, start, end)) : matches
}

export function nextMatchIndex(current: number, count: number, direction: 1 | -1): number {
  return count > 0 ? (current + direction + count) % count : 0
}
