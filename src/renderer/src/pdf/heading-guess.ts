/** A point of a page, in the PDF's own units. */
export interface PagePoint {
  x: number
  y: number
}

export interface GuessedHeading {
  text: string
  level: number
  /** 1-based. */
  page: number
  /** The top left corner of the heading. */
  at: PagePoint
}

/** The part of a pdf.js text item this needs; its marked-content items have none of it. */
interface TextPiece {
  str: string
  transform: number[]
  width: number
  fontName: string
}

/** Text on one baseline without a wide gap. Lengths are in points, `x` and `y` from the page's top left. */
export interface PageLine {
  text: string
  x: number
  y: number
  width: number
  size: number
  fonts: string[]
  /** Other text follows or comes before on the same baseline: a table row, a line of contents. */
  row: boolean
  /** Down from the line before it; 0 when that one is not above. */
  gap: number
  at: PagePoint
}

export interface PageText {
  height: number
  lines: PageLine[]
}

/** Larger than the body text by this much is a heading by its size alone. */
const LARGER = 1.12
/** Longer text than this is no heading. */
const MAX_LENGTH = 120
const MAX_LINES = 3
/** Fewer headings than this are no help. */
const MIN_HEADINGS = 3
const MAX_HEADINGS = 2000
/** So many kinds of large text are a poster or a bad scan, not a structure. */
const MAX_STYLES = 8
/** Pages gone through in one step; the window can draw after each. */
export const PAGES_AT_ONCE = 20

const NUMERAL = '(?:\\d{1,3}|[IVXLC]{1,6}|[Ⅰ-Ⅻ]|one|two|three|four|five|six|seven|eight|nine|ten)'
const END = '(?=[\\s.:(–—-]|$)'
/** A chapter that says so, and how deep that is. */
const LABELS: [RegExp, number][] = [
  [/^제\s*\d+\s*[편부](?=[\s.:(]|$)/, 0],
  [/^제?\s*\d+\s*장(?=[\s.:(]|$)/, 1],
  [/^제\s*\d+\s*절(?=[\s.:(]|$)/, 2],
  [/^제\s*\d+\s*조(?=[\s.:(]|$)/, 3],
  [new RegExp(`^part\\s+${NUMERAL}${END}`, 'i'), 0],
  [new RegExp(`^chapter\\s+${NUMERAL}${END}`, 'i'), 1],
  [new RegExp(`^(?:appendix|부록)\\s+(?:[A-Z]|${NUMERAL})${END}`, 'i'), 1]
]
const CAPTION =
  /^[[(<〈【]?\s*(?:그림|표|사진|도표|수식|식|figure|fig\.?|table|tab\.|listing|algorithm|chart|equation|eq\.)\s*[[(<]?\s*(?:[A-Z][.-]?)?\d/i
const LEADERS = /(?:[.·․]\s?){4}|…{2}/
const ADDRESS = /@|https?:|www\./i
const WORD = /\p{L}{2}|[\p{Script=Han}\p{Script=Hangul}]/u

/** How deep a heading's number says it is (1.2 is 2); null without a number. */
export function numberDepth(text: string): number | null {
  const label = labelDepth(text)
  if (label !== null) return label
  const digits = /^(?:\d{1,2}|[A-Z](?=\.\d))((?:\.\d{1,2})*)(?:[.)]\s*|\s+)(?=[^\s\d])/.exec(text)
  if (digits) return digits[1].split('.').length
  if (/^(?:[Ⅰ-Ⅻ][.\s]|[IVXLC]{1,6}\.\s|[A-Z]\.\s)/.test(text)) return 1
  return /^[가-하][.)]\s/.test(text) ? 3 : null
}

function labelDepth(text: string): number | null {
  return LABELS.find(([pattern]) => pattern.test(text))?.[1] ?? null
}

/** Nothing but a number or a label: "3", "1.2", "제3장", "Chapter 4". */
const onlyNumber = (text: string): boolean =>
  /^(?:\d{1,2}(?:\.\d{1,2})*|[IVXLC]{1,6}|[Ⅰ-Ⅻ]|[A-Z](?:\.\d{1,2})+)[.)]?$/.test(text) ||
  (labelDepth(text) !== null && /^(?:제?\s*\d+\s*\p{L}|\p{L}+\s+[^\s.:]+)[.:]?$/u.test(text))

/** The lines of a page, in the order the PDF lists them. `view` turns its units into the page as shown. */
export function pageLines(items: readonly object[], view: number[]): PageLine[] {
  const lines: PageLine[] = []
  /** Letters of each size in the line: a raised number or a drop cap does not set it. */
  let sizes = new Map<number, number>()
  let line: PageLine | undefined
  const finish = (): void => {
    if (!line) return
    line.text = line.text.replace(/\s+/g, ' ').trim()
    line.size = [...sizes].sort((a, b) => b[1] - a[1])[0][0]
    const before = lines.at(-1)
    const down = before ? line.y - before.y : 0
    line.gap = before && down > 0 && line.x < before.x + before.width ? down : 0
    lines.push(line)
    line = undefined
  }
  for (const item of items as Partial<TextPiece>[]) {
    // Chromium writes some spaces as a zero character.
    // eslint-disable-next-line no-control-regex
    const str = item.str?.replace(/[\u0000-\u001f]/g, ' ')
    if (!str || !item.transform || item.width === undefined) continue
    const [a, b, c, d, e, f] = item.transform
    const right = [view[0] * a + view[2] * b, view[1] * a + view[3] * b]
    if (right[0] <= 0 || Math.abs(right[1]) > right[0] * 0.05) continue // turned text
    const size = Math.round(Math.hypot(c, d) * 10) / 10
    const x = view[0] * e + view[2] * f + view[4]
    const y = view[1] * e + view[3] * f + view[5]
    const letters = str.replace(/\s/g, '').length
    let row = false
    if (line) {
      const space = x - line.x - line.width
      const height = Math.max(size, line.size)
      const level = Math.abs(y - line.y) < height * 0.4
      const wide = space > height * (onlyNumber(line.text.trim()) ? 4 : 1.5)
      if (level && !wide && space > -height) {
        if (space > height * 0.2 && !/\s$/.test(line.text) && !/^\s/.test(str)) line.text += ' '
      } else if (letters) {
        row = level && wide
        line.row ||= row
        finish()
      } else continue
    }
    if (!line) {
      if (!letters) continue
      const at = { x: e + 0.9 * c, y: f + 0.9 * d }
      line = { text: '', x, y, width: 0, size, fonts: [], row, gap: 0, at }
      sizes = new Map()
    }
    line.text += str
    // A space counts only once a word follows: pdf.js fills the gap between two cells with one.
    if (!letters) continue
    line.width = Math.max(line.width, x + item.width - line.x)
    sizes.set(size, (sizes.get(size) ?? 0) + letters)
    if (item.fontName && !line.fonts.includes(item.fontName)) line.fonts.push(item.fontName)
  }
  finish()
  return lines
}

/** What most of the text looks like: its size, and the usual step from line to line. */
export interface BodyText {
  size: number
  leading: number
}

export function bodyText(pages: readonly PageText[]): BodyText | null {
  const letters = new Map<number, number>()
  for (const { lines } of pages)
    for (const { size, text } of lines) {
      const near = Math.round(size * 2) / 2
      letters.set(near, (letters.get(near) ?? 0) + text.length)
    }
  const size = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!size) return null
  const gaps = pages
    .flatMap(({ lines }) => lines)
    .filter((line) => Math.abs(line.size - size) < 0.5 && line.gap > 0 && line.gap < size * 3)
    .map((line) => line.gap)
    .sort((a, b) => a - b)
  return { size, leading: gaps[gaps.length >> 1] ?? size * 1.4 }
}

const isLarge = (line: PageLine, body: BodyText): boolean => line.size >= body.size * LARGER

function readsAsHeading({ text, row }: PageLine): boolean {
  if (row || text.length > MAX_LENGTH) return false
  if (onlyNumber(text)) return true
  if (!WORD.test(text) || /^[•‣◦●·*–-]/.test(text) || /[,;]$/.test(text)) return false
  if (/[.。]$/.test(text) && numberDepth(text) === null) return false
  if (CAPTION.test(text) || LEADERS.test(text) || ADDRESS.test(text)) return false
  // A formula is mostly signs.
  const words = text.replace(/^[\d.\s]+/, '').replace(/\s/g, '')
  return (words.match(/\p{L}/gu) ?? []).length >= words.length / 2
}

/** Stands apart: more room above than between two lines, or first on its page or column. */
const standsApart = (line: PageLine, body: BodyText): boolean =>
  !line.gap || line.gap > body.leading * 1.2

/** Text of the body's size that is a heading if its letters are bold. */
export function needsWeight(line: PageLine, body: BodyText): boolean {
  return (
    !isLarge(line, body) &&
    line.size >= body.size * 0.95 &&
    (standsApart(line, body) || numberDepth(line.text) !== null) &&
    readsAsHeading(line)
  )
}

/** A heading at the body's size and weight: "제3장 …", or "II. RELATED WORK" in capitals. */
function isLabelled(line: PageLine, body: BodyText): boolean {
  const { text, size } = line
  if (size < body.size * 0.75 || text.length > MAX_LENGTH / 2 || !standsApart(line, body))
    return false
  if (/[.。]$/.test(text)) return false
  if (labelDepth(text) !== null) return true
  return size >= body.size * 0.95 || /^[IVXLC]+\./.test(text)
    ? numberDepth(text) !== null && /\p{Lu}{4}/u.test(text) && !/\p{Ll}/u.test(text)
    : false
}

/** Finds lines that stand in the same place on several pages: running heads and page numbers. */
function repeatFinder(
  pages: readonly PageText[],
  body: BodyText
): (line: PageLine, page: PageText) => boolean {
  const places = new Map<string, number[]>()
  const keys = (line: PageLine, height: number): string[] => {
    const margin = line.y < height * 0.12 || line.y > height * 0.88
    if (!margin && !isLarge(line, body)) return []
    const size = Math.round(line.size)
    const same = `${size} ${line.text}`
    // Large text that differs only in its number is "1장", "2장", not a page number.
    return margin && !isLarge(line, body)
      ? [same, `${size}#${line.text.replace(/\d+/g, '#')}`]
      : [same]
  }
  for (const { lines, height } of pages)
    for (const line of lines)
      if (line.text.length <= MAX_LENGTH)
        for (const key of keys(line, height)) {
          const found = places.get(key)
          if (found) found.push(line.y)
          else places.set(key, [line.y])
        }
  return (line, { height }) =>
    keys(line, height).some((key) => {
      const enough = isLarge(line, body) || key.includes('#') ? 3 : 2
      return (places.get(key) ?? []).filter((y) => Math.abs(y - line.y) < 3).length >= enough
    })
}

interface Candidate extends GuessedHeading {
  size: number
  depth: number | null
  /** The next line of the page is a heading of the same size too. */
  followed: boolean
}

/**
 * The headings of a document without bookmarks, told from its text; empty when they do not
 * make a believable outline. `isBold` is false for a font that is not known. It stops after
 * every few pages, so that a long document does not hold up the window.
 */
export function* guessHeadings(
  pages: readonly PageText[],
  body: BodyText,
  isBold: (font: string) => boolean
): Generator<void, GuessedHeading[]> {
  const repeats = repeatFinder(pages, body)
  const bold = (line: PageLine): boolean => line.fonts.length > 0 && line.fonts.every(isBold)
  const found: Candidate[] = []
  for (const [index, page] of pages.entries()) {
    if (index % PAGES_AT_ONCE === PAGES_AT_ONCE - 1) yield
    const { lines } = page
    let last: Candidate | undefined
    for (let i = 0; i < lines.length;) {
      const first = lines[i]
      // Most lines are inside a paragraph; the rest of this is not for them.
      if (!isLarge(first, body) && !standsApart(first, body) && !/^[^\p{Ll}]/u.test(first.text)) {
        last = undefined
        i++
        continue
      }
      const label =
        onlyNumber(first.text) && (labelDepth(first.text) !== null || isLarge(first, body))
      // Taken whole, however long: more lines than a heading has are a paragraph.
      const run = [first]
      for (let next = lines[i + run.length]; next; next = lines[i + run.length]) {
        const before = run[run.length - 1]
        const sameLook =
          Math.abs(next.size - before.size) < 0.6 &&
          (isLarge(before, body) || (bold(before) && bold(next)))
        const joins =
          label && run.length === 1
            ? // "Chapter 4" over its title, which is often larger.
              next.gap > 0 && next.gap < next.size * 3 && isLarge(next, body)
            : sameLook &&
              next.gap > 0 &&
              next.gap < next.size * 1.9 &&
              numberDepth(next.text) === null &&
              !(Math.abs(next.x - first.x) < 1 && before.width < next.width * 0.5)
        if (!joins || next.row) break
        run.push(next)
      }
      i += run.length
      const text = joinLines(run.map((line) => line.text))
      const heading =
        run.length <= MAX_LINES + 1 &&
        text.length <= MAX_LENGTH * 1.5 &&
        // A lone number is a page number or a label in a figure.
        !(run.length === 1 && onlyNumber(text) && labelDepth(text) === null) &&
        run.every(readsAsHeading) &&
        (run.some((line) => isLarge(line, body)) ||
          (needsWeight(first, body) && bold(first)) ||
          isLabelled(first, body)) &&
        !repeats(first, page)
      if (!heading) {
        last = undefined
        continue
      }
      const size = Math.max(...run.map((line) => line.size))
      if (last && Math.abs(last.size - size) < 0.6) last.followed = true
      last = {
        text,
        level: 1,
        page: index + 1,
        at: first.at,
        size: Math.max(size, body.size),
        depth: numberDepth(text),
        followed: false
      }
      // Slides carry a title on over several pages.
      if (found.at(-1)?.text !== text) found.push(last)
    }
  }

  let styles = groupStyles(found).filter(({ items }, rank) => {
    const { length } = items
    // Large text line after line is a list or a paragraph.
    if (length > 2 && items.filter((item) => item.followed).length > length / 2) return false
    // The authors and dates of a title page.
    const cover = items.every((item) => item.page === 1 && item.depth === null)
    return rank === 0 || pages.length === 1 || !cover
  })
  if (styles.length > MAX_STYLES) return []
  // Too much: without the smallest kind it may still be an outline.
  const count = (): number => styles.reduce((sum, { items }) => sum + items.length, 0)
  const most = Math.min(pages.length * 4 + 10, MAX_HEADINGS)
  while (count() > most) styles = styles.slice(0, -1)
  if (count() < MIN_HEADINGS) return []
  return withLevels(styles, found)
}

interface Style {
  size: number
  items: Candidate[]
}

/** Largest first; sizes that differ by a rounding are one. */
function groupStyles(found: Candidate[]): Style[] {
  const styles: Style[] = []
  for (const item of [...found].sort((a, b) => b.size - a.size)) {
    const style = styles.at(-1)
    if (style && style.size - item.size < style.size * 0.03) style.items.push(item)
    else styles.push({ size: item.size, items: [item] })
  }
  return styles
}

/** Size gives the level; within one size the numbers do (1, 1.1). No level is skipped. */
function withLevels(styles: Style[], found: Candidate[]): GuessedHeading[] {
  const ranks = new Map<Candidate, number>()
  let base = 0
  for (const { items } of styles) {
    const depths = items.map(({ depth }) => depth).filter((depth) => depth !== null)
    const top = depths.length ? Math.min(...depths) : 0
    for (const item of items) ranks.set(item, base + (item.depth ?? top) - top)
    base += (depths.length ? Math.max(...depths) - top : 0) + 1
  }
  const open: number[] = []
  return found.flatMap((item) => {
    const rank = ranks.get(item)
    if (rank === undefined) return []
    while (open.length && open[open.length - 1] >= rank) open.pop()
    open.push(rank)
    return [{ text: item.text, level: open.length, page: item.page, at: item.at }]
  })
}

function joinLines(texts: string[]): string {
  return texts.reduce((all, next) => {
    if (/\p{Ll}-$/u.test(all) && /^\p{Ll}/u.test(next)) return all.slice(0, -1) + next
    // Chinese and Japanese put no space between words.
    const tight = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(all)
    return tight && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(next)
      ? all + next
      : `${all} ${next}`
  })
}
