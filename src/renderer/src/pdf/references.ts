export type ReferenceKind = 'figure' | 'table' | 'equation'

/** "Fig. 3a", "표 2-1", "Eq. (2)": what it names, without the letter of a part. */
export interface Reference {
  kind: ReferenceKind
  /** Written one way: 2-1 and 2.1 are both "2.1". */
  number: string
}

const FIGURE = '[Ff]igures?|FIGURES?|[Ff]igs?\\.?|FIGS?\\.?|그림'
const TABLE = '[Tt]ables?|TABLES?|T(?:ab|AB)s?\\.|표'
const EQUATION = '[Ee]quations?|EQUATIONS?|[Ee]qn?s?\\.?|(?:수|방정|관계)?식'
/** Not inside another word: "config 3", "목표 1", "방식 (2)". */
const WORD = new RegExp(`(?<![A-Za-z가-힣])(?:(${FIGURE})|(${TABLE})|(?:${EQUATION}))\\s{0,3}`, 'g')
/** "그림 3장", "표 2개" count pictures and tables. */
const AFTER = '(?![A-Za-z0-9]|개|장|점|종|번째|가지)'
const number = (dash: string): RegExp => {
  const digits = `(?:[A-Z]{1,2}[.-]?)?\\d{1,3}(?:[.${dash}]\\d{1,3})*|[IVX]{1,5}`
  return new RegExp(
    `(?:\\((${digits})[a-z]?\\)|(${digits})(?:[a-z]|\\s?\\([a-z]\\))?)${AFTER}`,
    'y'
  )
}
const ONE = number('‐‑–-')
/** In "Figures 3–5" the dash is a range. */
const OF_MANY = number('‐‑-')
const AND = /\s*(?:,\s*and\b|,|and\b|&|to\b|[–—~])\s*/y

/** The references in a text, each with its place there. */
export function referencesIn(text: string): (Reference & { start: number; end: number })[] {
  const found: (Reference & { start: number; end: number })[] = []
  for (const word of text.matchAll(WORD)) {
    const kind = word[1] ? 'figure' : word[2] ? 'table' : 'equation'
    const many = /s\.?\s*$/i.test(word[0])
    const pattern = many ? OF_MANY : ONE
    let start = word.index
    let at = start + word[0].length
    for (;;) {
      pattern.lastIndex = at
      const match = pattern.exec(text)
      if (!match) break
      const end = pattern.lastIndex
      const name = (match[1] ?? match[2]).replace(/[‐‑–-]/g, '.').replace(/^([A-Z]+)\./, '$1')
      // Another document's, or one of a supplement that counts from 1 again.
      const foreign =
        /^\s+(?:of|in|from)\s+(?:\[|[Rr]ef)/.test(text.slice(end, end + 20)) ||
        (/^\d/.test(name) &&
          /(?:Suppl\.|Supplementa(?:ry|l)|Extended Data)\s*$/i.test(
            text.slice(Math.max(0, start - 20), start)
          ))
      if (!foreign) found.push({ kind, number: name, start, end })
      if (!many) break
      AND.lastIndex = end
      if (!AND.test(text)) break
      start = at = AND.lastIndex
    }
  }
  return found
}
