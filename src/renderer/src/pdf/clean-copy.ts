import {
  isKorean,
  koreanSpace,
  readKorean,
  wordKey,
  type KoreanText,
  type WordBreak
} from './korean-space'

/** A pdf.js text item. Its position is in the PDF's own units, so the zoom does not matter. */
export interface PdfText {
  str: string
  transform: number[]
  width: number
  height: number
  fontName: string
  hasEOL: boolean
}

/** A place in a page's text: an item, and how far into its string. */
type Place = [item: number, offset: number]

export interface CopiedPage {
  items: PdfText[]
  /** The selected part; all of the page without. */
  from?: Place
  to?: Place
  /** Fonts marked as having letters of one width, as code has. */
  fixedFonts?: ReadonlySet<string>
  /** The page's text as it is drawn, with the spaces at line ends that pdf.js leaves out. */
  drawn?: string
}

interface Line {
  page: number
  text: string
  /** What of it is selected. */
  picked: string
  /** Along the line and up from it, whichever way the text is turned. */
  left: number
  right: number
  base: number
  size: number
  angle: number
  /** Table cells, dotted leaders, code or text from right to left: a line of its own. */
  fixed: boolean
}

interface Page {
  lines: Line[]
  leading: Map<number, number>
  korean: KoreanText
  words: ReadonlySet<string>
  /** `drawn` without its spaces and invisible hyphens, and where they were. */
  letters: string
  marks: ReadonlyMap<number, string>
  /** The file has spaces at line ends, so a line without one goes on in the same word. */
  endsWithSpaces: boolean
}

const BULLET = /^[•‣◦▪▫■□○●◆◇▶▷►※☞✓✔❖\p{Co}]/u
/** Also found inside a sentence, where a line happens to break before it. */
const NUMBER =
  /^(?:[-–—*·]\s|(?:\d{1,3}(?:\.\d{1,3})*[.)]|\(\d{1,3}\)|[a-zA-Z][.)]|\([a-zA-Z]\)|[가나다라마바사아자차카타파하][.)]|\[\d{1,3}\]|[ivx]{1,4}[.)])\s|[①-⑳]|제\s?\d+\s?[장절조항관편](?:의\d+)?(?:[\s(]|$))/
const SENTENCE_END = /[.!?。．？！:;…][)\]"'”’」』]*$/
const LEADERS = /(?:[.·…]\s?){5,}/
const PAGE_NUMBER = /^[-–—\s]*(?:\d{1,4}|[ivxlc]{1,6})(?:\s*\/\s*\d{1,4})?[-–—\s]*$/
/** No spaces between words: Han, kana and their punctuation. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\u3000-\u303f\uff00-\uffef]/u

const HYPHEN = /(\p{L}+)[-\u2010]$/u
/** Words that keep their hyphen: "well-known", "rule-based". */
const COMPOUND =
  /^(?:well|self|high|low|long|short|half|cross|real|large|small|one|two|three|four|five|non)$/i
const COMPOUND_END = /^(?:based|aligned|free|level|specific|driven|oriented|scale)$/i
/** After the first of these it is only a syllable: "low-er", "real-ity". */
const SYLLABLE =
  /^(?:e[rd]|est|ly|ness|ings?|ish|ity|i[sz]\w+|ages?|en(?:ed|ing|s)?|ware|teen(?:th)?|ty|th|al|y|s)$/i

const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by

function readLines(page: CopiedPage, number: number): Line[] {
  const { items, from = [0, 0], to = [items.length, 0], fixedFonts } = page
  const lines: Line[] = []
  let parts: { size: number; base: number; length: number }[] = []
  // Letters in a font marked as fixed, and the widths of the Latin ones. Fonts for Hangul and
  // Han are often marked so too, but there "." is not as wide as "m".
  let fixed = 0
  let widths: number[] = []
  let line: Line | undefined
  let gaps: number[] = []
  let ended = true

  const close = (): void => {
    if (!line) return
    // Those of most of its letters, not of a superscript.
    const letters = (size: number): number =>
      parts.reduce((sum, part) => sum + (part.size === size ? part.length : 0), 0)
    ;({ size: line.size, base: line.base } = parts.reduce((best, part) =>
      letters(part.size) > letters(best.size) ? part : best
    ))
    const length = parts.reduce((sum, part) => sum + part.length, 0)
    // Cells stand apart; the words of a justified line do so evenly.
    const widest = Math.max(...gaps, 0)
    const cells = widest > line.size * 1.5 && (gaps.length < 3 || widest > Math.min(...gaps) * 2.5)
    line.fixed =
      cells ||
      LEADERS.test(line.text) ||
      /[\u0590-\u08ff]/.test(line.text) ||
      (widths.length > 0 &&
        near(Math.min(...widths), Math.max(...widths), 0.02) &&
        fixed > length / 2)
    line = undefined
  }

  items.forEach((item, index) => {
    if (item.hasEOL && !item.str) ended = true
    if (!item.str) return
    const start = index < from[0] ? Infinity : index === from[0] ? from[1] : 0
    const end = index > to[0] ? 0 : index === to[0] ? to[1] : Infinity
    const picked = item.str.slice(start, end)
    if (!item.str.trim()) {
      if (line) {
        line.text += item.str
        line.picked += picked
      }
      ended ||= item.hasEOL
      return
    }
    const [a, b, , , x, y] = item.transform
    const angle = Math.atan2(b, a)
    const left = x * Math.cos(angle) + y * Math.sin(angle)
    const base = y * Math.cos(angle) - x * Math.sin(angle)
    const size = item.height
    const gap = line ? left - line.right : 0
    // pdf.js also ends a line at a piece that is drawn anew, such as the rest of a formula.
    const goesOn =
      line &&
      (!ended ||
        (near(angle, line.angle, 0.01) &&
          near(base, line.base, Math.max(size, line.size) * 0.6) &&
          near(gap, 0, size)))
    if (!goesOn) close()
    if (!line) {
      line = {
        page: number,
        text: '',
        picked: '',
        left,
        right: left,
        base,
        size,
        angle,
        fixed: false
      }
      lines.push(line)
      parts = []
      fixed = 0
      widths = []
      gaps = []
    } else if (gap > size * 0.15) {
      gaps.push(gap)
      if (!/\s$/.test(line.text)) {
        line.text += ' '
        if (line.picked && picked) line.picked += ' '
      }
    }
    line.text += item.str
    line.picked += picked
    line.left = Math.min(line.left, left)
    line.right = Math.max(line.right, left + item.width)
    parts.push({ size, base, length: item.str.trim().length })
    if (fixedFonts?.has(item.fontName)) {
      const length = item.str.trim().length
      fixed += length
      if (/^[!-~\s]+$/.test(item.str)) widths.push(item.width / item.str.length / size)
    }
    ended = item.hasEOL
  })
  close()
  for (const each of lines) each.text = each.text.trim()
  return lines
}

const sameSize = (a: Line, b: Line): boolean =>
  near(a.size, b.size, a.size * 0.08) && near(a.angle, b.angle, 0.01)
const sizeKey = (line: Line): number => Math.round(line.size)
const below = (a: Line, b: Line): number => a.base - b.base
/** b is the line under a, in the same column. */
const isUnder = (a: Line | undefined, b: Line | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.page === b.page &&
  sameSize(a, b) &&
  below(a, b) > 0 &&
  a.left < b.right &&
  b.left < a.right

function readPage(copied: CopiedPage, number: number): Page {
  const lines = readLines(copied, number)
  // The usual distance between two lines of a size: among the smallest, as gaps are larger.
  const steps = new Map<number, number[]>()
  const breaks: WordBreak[] = []
  const words = new Set<string>()
  lines.forEach((line, i) => {
    const tokens = line.text.split(/\s+/)
    for (const token of tokens.slice(1, -1))
      for (const word of [token, ...token.split(/[^\p{L}\p{N}]+/u)]) words.add(wordKey(word))
    const next = lines[i + 1]
    if (!isUnder(line, next)) return
    const same = steps.get(sizeKey(line))
    if (same) same.push(below(line, next))
    else steps.set(sizeKey(line), [below(line, next)])
    breaks.push([tokens.at(-1)!, next.text.split(/\s+/, 1)[0]])
  })
  const leading = new Map(
    [...steps].map(([size, all]) => [
      size,
      all.sort((a, b) => a - b)[Math.floor((all.length - 1) / 4)]
    ])
  )
  const page: Page = {
    lines,
    leading,
    korean: readKorean(words, breaks),
    words,
    letters: '',
    marks: new Map(),
    endsWithSpaces: false
  }
  if (copied.drawn) {
    const marks = new Map<number, string>()
    for (const char of copied.drawn)
      if (/[\s\u00ad]/.test(char)) marks.set(page.letters.length, char)
      else page.letters += char
    page.marks = marks
    const prose = lines.filter((line) => !line.fixed)
    const ends = prose.slice(0, -1).map((line, i) => drawnBetween(page, line, prose[i + 1]))
    page.endsWithSpaces =
      ends.filter((found) => found.length && found.every((mark) => mark?.trim() === '')).length >
      ends.length * 0.15
  }
  return page
}

/** What the file has between two lines, for each place where it has their text. */
function drawnBetween(page: Page, a: Line, b?: Line): (string | undefined)[] {
  const end = a.text.replace(/\s/g, '').slice(-8)
  const both = end + (b?.text.replace(/\s/g, '').slice(0, 8) ?? '')
  const found: (string | undefined)[] = []
  for (let at = -1; (at = page.letters.indexOf(both, at + 1)) >= 0;)
    found.push(page.marks.get(at + end.length))
  return found
}

const leadingOf = (page: Page, line: Line): number =>
  page.leading.get(sizeKey(line)) ?? line.size * 2

/** No wider apart than the lines of a paragraph. */
function isClose(page: Page, a: Line, b: Line): boolean {
  const down = below(a, b)
  if (down <= leadingOf(page, a) * 1.25) return true
  // Text set wider than the rest of the page: the same step again, inside a sentence.
  if (down > a.size * 4 || SENTENCE_END.test(a.text)) return false
  const at = page.lines.indexOf(a)
  const [before, after] = [page.lines[at - 1], page.lines[at + 2]]
  return (
    (isUnder(before, a) && near(below(before, a), down, down * 0.04)) ||
    (isUnder(b, after) && near(below(b, after), down, down * 0.04))
  )
}

/** How far right the lines around this one go, and whether they all end there. */
function column(page: Page, line: Line): { right: number; justified: boolean; block: Line[] } {
  const { lines } = page
  // The lines right above and below, as far as they follow each other.
  let first = lines.indexOf(line)
  let last = first
  while (isUnder(lines[first - 1], lines[first]) && isClose(page, lines[first - 1], lines[first]))
    first--
  while (isUnder(lines[last], lines[last + 1]) && isClose(page, lines[last], lines[last + 1]))
    last++
  const block = lines.slice(first, last + 1)
  // Lines that begin as these do, wherever they are; but beside these may stand a column.
  let alike = lines.filter(
    (other) =>
      !other.fixed &&
      sameSize(line, other) &&
      block.some((each) => near(each.left, other.left, line.size * 0.6))
  )
  const edges = lines
    .filter(
      (other) =>
        other.base < lines[first].base + line.size &&
        other.base > lines[last].base - line.size &&
        near(other.angle, line.angle, 0.01) &&
        block.every((each) => other.left >= each.right)
    )
    .map((other) => other.left)
  const limit = Math.min(...edges)
  // Lines that end at about one edge show it themselves, as beside a picture.
  const own = Math.max(...block.map((each) => each.right))
  const full = block.filter((each) => own - each.right < line.size * 1.5).length
  const isWide = own - Math.min(...block.map((each) => each.left)) > line.size * 15
  if (isWide && block.length > 2 && full >= (block.length - 1) * 0.7) alike = block
  const rights = alike.map((other) => other.right).filter((right) => right <= limit)
  const right = Math.max(line.right, ...rights)
  const atEdge = rights.filter((each) => near(each, right, 0.5)).length
  return { right, justified: atEdge > 2 && atEdge >= rights.length * 0.4, block }
}

/** The line ends where there was room for more: the paragraph ends with it. */
function isShort(page: Page, line: Line, next: Line): boolean {
  const { right, justified, block } = column(page, line)
  // Names, verses, entries: a paragraph has no capital at each line.
  const capital = ({ text }: Line): boolean => /^\p{Lu}/u.test(text)
  if (
    capital(line) &&
    capital(next) &&
    !SENTENCE_END.test(line.text) &&
    block.length > 2 &&
    block.filter(capital).length >= block.length * 0.8
  )
    return true
  const room = right - line.right
  if (justified && SENTENCE_END.test(line.text)) return room > line.size * 0.7
  const [word] = next.text.split(/\s+/, 1)
  const wide = UNSPACED.test(word) || isKorean(word)
  const average = (next.right - next.left) / next.text.length
  const width = word.length * (wide ? line.size * 0.95 : average)
  return room > width + line.size * 0.6
}

const startsItem = (line: Line): boolean => BULLET.test(line.text) || NUMBER.test(line.text)
/** The kind of a line's number: the same for "1." and "2.", or for "가." and "나.". */
const numberKind = (line: Line): string | undefined =>
  NUMBER.exec(line.text)?.[0]
    .replace(/\d+/g, '1')
    .replace(/[a-z]/gi, 'a')
    .replace(/[가-하](?=[.)])/, '가')

/** Whether b goes on with a's paragraph. */
function goesOn(pageA: Page, a: Line, pageB: Page, b: Line): boolean {
  if (a.fixed || b.fixed || !sameSize(a, b) || BULLET.test(b.text)) return false
  const ends = SENTENCE_END.test(a.text)
  if (NUMBER.test(b.text) && (ends || numberKind(a) === numberKind(b))) return false
  if (isShort(pageA, a, b)) return false
  const em = a.size
  if (isUnder(a, b)) {
    if (!isClose(pageA, a, b)) return false
    // Centered lines: titles, names.
    const shift = Math.abs(a.left - b.left)
    if (shift > em * 0.3 && near(a.left + a.right, b.left + b.right, shift * 0.7)) return false
    // Indented: a new paragraph, unless it hangs under a list item.
    if (b.left - a.left > em * 0.6) return startsItem(a) && b.left - a.left < em * 4
    // Back at the edge: only from the first line of a paragraph.
    if (a.left - b.left <= em * 0.6) return true
    const above = pageA.lines[pageA.lines.indexOf(a) - 1]
    const isFirst =
      !isUnder(above, a) || !near(above.left, a.left, em * 0.6) || !isClose(pageA, above, a)
    return isFirst && a.left - b.left < em * 4
  }
  // The next column or page: only in the middle of a sentence.
  if (ends || (pageA === pageB && below(a, b) > 0) || column(pageA, a).block.length < 2)
    return false
  const next = pageB.lines[pageB.lines.indexOf(b) + 1]
  const indented = isUnder(b, next) && isClose(pageB, b, next) && next.left < b.left - em * 0.6
  return !indented
}

/** What stands between two lines of a paragraph: a space, nothing, or no more hyphen. */
function join(pageA: Page, a: Line, pageB: Page, b: Line): { cut: boolean; space: boolean } {
  const before = a.text.split(/\s+/).at(-1)!
  const after = b.text.split(/\s+/, 1)[0]
  const nothing = { cut: false, space: false }
  if (
    /^\W*(?:https?:|www\.)/.test(before) &&
    (/[/\-_=&?.%#]$/.test(before) || /[/=&?%]/.test(after))
  )
    return nothing
  const left = HYPHEN.exec(before)?.[1]
  if (left) {
    const right = /^\p{L}+/u.exec(after)?.[0] ?? ''
    const known = (word: string): boolean => pageA.words.has(word) || pageB.words.has(word)
    const stem = before.slice(0, -1)
    const rest = wordKey(after)
    const keeps =
      !/^\p{Ll}/u.test(after) ||
      known(wordKey(`${stem}-${rest}`)) ||
      (!known(wordKey(stem + rest)) &&
        // "state-of-/the-art"
        (/[-\u2010]/.test(stem + rest) ||
          COMPOUND_END.test(right) ||
          (COMPOUND.test(left) && !SYLLABLE.test(right))))
    return { cut: !keeps, space: false }
  }
  if (/[-\u2010/—]$/.test(before) && before.length > 1) return nothing
  const [last, first] = [before.slice(-1), after[0]]
  const drawn = drawnBetween(pageA, a, pageA === pageB ? b : undefined)
  if (drawn.includes('\u00ad')) return nothing
  if (isKorean(before + after)) {
    if (drawn.some((mark) => mark?.trim() === '')) return { cut: false, space: true }
    if (drawn.length && pageA.endsWithSpaces) return nothing
    return { cut: false, space: koreanSpace(before, after, pageA.korean) }
  }
  return { cut: false, space: !UNSPACED.test(last) && !UNSPACED.test(first) }
}

/** Above or below all else on its page: a page number, or what a page beside it has there too. */
function isFurniture(pages: Page[], line: Line): boolean {
  const others = pages[line.page].lines.filter((other) => !near(other.base, line.base, 1))
  const apart = line.size * 2
  if (
    others.some((other) => below(other, line) < apart) &&
    others.some((other) => below(line, other) < apart)
  )
    return false
  if (PAGE_NUMBER.test(line.text)) return true
  const plain = (text: string): string => text.replace(/\d+/g, '#')
  return [line.page - 1, line.page + 1].some((page) =>
    pages[page]?.lines.some(
      (other) => near(other.base, line.base, 2) && plain(other.text) === plain(line.text)
    )
  )
}

/**
 * The selected text with its paragraphs in one line each. A PDF knows only lines, so this
 * goes by how they lie on the page. Where in doubt the line break stays.
 */
export function cleanText(copied: CopiedPage[]): string {
  const pages = copied.map(readPage)
  let lines = pages.flatMap((page) => page.lines).filter((line) => line.picked.trim())
  // Page numbers and running heads go where a sentence reads on over them.
  const body = lines.filter((line) => !isFurniture(pages, line))
  const reads = (a: Line, b: Line): boolean => goesOn(pages[a.page], a, pages[b.page], b)
  const dropped = new Set<Line>()
  body.forEach((line, i) => {
    const next = body[i + 1]
    if (next && next.page !== line.page && reads(line, next))
      for (const each of lines.slice(lines.indexOf(line) + 1, lines.indexOf(next)))
        dropped.add(each)
  })
  lines = lines.filter((line) => !dropped.has(line))

  let text = ''
  lines.forEach((line, i) => {
    const before = lines[i - 1]
    let picked = line.picked.trim()
    if (before && reads(before, line)) {
      const { cut, space } = join(pages[before.page], before, pages[line.page], line)
      if (cut) text = text.slice(0, -1)
      if (space) picked = ` ${picked}`
    } else if (before) picked = `\n${picked}`
    text += picked
  })
  // Glyphs of two letters, and radicals for the same Han letters.
  return text.replace(/[\u2f00-\u2fdf\ufb00-\ufb06]/g, (char) => char.normalize('NFKC'))
}
