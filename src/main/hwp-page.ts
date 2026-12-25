import { decodeEntities } from './html-text'

// rhwp draws each letter of a Hangul document as a text of its own. A reader looks for words, so
// the letters of a line are put back together here, each still where it was.

/** A run of text as rhwp's getPageTextLayout tells it. */
export interface TextRun {
  text: string
  x: number
  y: number
  h: number
  /** Where each letter starts, from x. */
  charX: number[]
}

interface Letter {
  /** As written in the SVG, so `&` is `&amp;`. */
  text: string
  x: number
  y: number
  scale: number
  size: number
  /** The width it is pressed into, before the scale. */
  length: number | null
  /** All that decides how it looks. */
  look: string
}

const LETTERS = /(?:<text\b[^>]*>[^<]*<\/text>\s*)+/g
const LETTER = /<text\b([^>]*)>([^<]*)<\/text>/g
const PLACE = /^translate\((-?[\d.]+),(-?[\d.]+)\) scale\(([\d.]+),1\)$/
/** Anything else is set in a way of its own, such as in a formula or a chart. */
const KNOWN =
  /^(x|y|transform|textLength|lengthAdjust|font-family|font-size|font-weight|font-style|fill|stroke|stroke-width)$/

function readLetter(attributes: string, text: string): Letter | null {
  const all = new Map(
    [...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])
  )
  if (!text.trim() || ![...all.keys()].every((name) => KNOWN.test(name))) return null
  const moved = PLACE.exec(all.get('transform') ?? '')
  if (all.has('transform') && !moved) return null
  return {
    text,
    x: Number(moved ? moved[1] : all.get('x')),
    y: Number(moved ? moved[2] : all.get('y')),
    scale: Number(moved?.[3] ?? 1),
    size: Number(all.get('font-size')),
    length: all.has('textLength') ? Number(all.get('textLength')) : null,
    look: [...all]
      .filter(([name]) => !/^(x|y|transform|textLength|lengthAdjust)$/.test(name))
      .map(([name, value]) => ` ${name}="${value}"`)
      .join('')
  }
}

/** The letters that follow a space: the drawing leaves spaces out. */
function lettersAfterSpace(runs: TextRun[]): (letter: Letter) => boolean {
  const found = new Map<string, TextRun[]>()
  let spaced = false
  let line = NaN
  for (const run of runs) {
    if (run.y !== line) spaced = false
    line = run.y
    ;[...run.text].forEach((text, at) => {
      if (!text.trim()) spaced = true
      else {
        const key = `${text}${Math.round(run.x + run.charX[at])}`
        if (spaced) found.set(key, [...(found.get(key) ?? []), run])
        spaced = false
      }
    })
  }
  return ({ text, x, y }) =>
    [-1, 0, 1].some((near) =>
      found
        .get(`${decodeEntities(text)}${Math.round(x) + near}`)
        ?.some((run) => y > run.y - 2 && y < run.y + run.h + 2)
    )
}

const short = (value: number): string => String(Math.round(value * 100) / 100)

function writeLine(line: Letter[], afterSpace: (letter: Letter) => boolean): string {
  const { y, scale } = line[0]
  let spans = ''
  for (let from = 0, to = 0; from < line.length; from = to) {
    const first = line[from]
    const pressed = first.length !== null
    let text = ''
    const places: string[] = []
    for (to = from; to < line.length; to++) {
      const letter = line[to]
      if (letter.look !== first.look || (letter.length !== null) !== pressed) break
      if (to > 0 && afterSpace(letter)) {
        const before = short(Math.max(line[to - 1].x, letter.x - letter.size * 0.3) / scale)
        if (!pressed) {
          text += ' '
          places.push(before)
        } else if (to > from) break
        // Outside the word, or it would take a part of the width that the word is pressed into.
        else spans += `<tspan x="${before}"> </tspan>`
      }
      text += letter.text
      places.push(short(letter.x / scale))
    }
    const last = line[to - 1]
    const width = (last.x - first.x) / scale + (last.length ?? 0)
    spans += pressed
      ? `<tspan x="${short(first.x / scale)}" textLength="${short(width)}" lengthAdjust="spacingAndGlyphs"${first.look}>${text}</tspan>`
      : `<tspan x="${places.join(' ')}"${first.look}>${text}</tspan>`
  }
  const transform = scale === 1 ? '' : ` transform="scale(${scale},1)"`
  return `<text y="${short(y)}"${transform}>${spans}</text>\n`
}

/** Puts the letters of each line into one text, with the spaces between its words. */
export function joinLetters(svg: string, runs: TextRun[]): string {
  const afterSpace = lettersAfterSpace(runs)
  return svg.replace(LETTERS, (letters) => {
    let html = ''
    let line: Letter[] = []
    const finish = (): void => {
      if (line.length) html += writeLine(line, afterSpace)
      line = []
    }
    for (const [whole, attributes, text] of letters.matchAll(LETTER)) {
      const letter = readLetter(attributes, text)
      const last = line.at(-1)
      const follows =
        letter &&
        last &&
        Math.abs(letter.y - last.y) < 0.1 &&
        letter.scale === last.scale &&
        letter.x > last.x &&
        letter.x - last.x < 3 * Math.max(letter.size, last.size)
      if (!follows) finish()
      if (letter) line.push(letter)
      else html += whole
    }
    finish()
    return html
  })
}

/** Where the font of Hangul's formulas keeps each letter. */
const FORMULA_LETTERS = new Map(
  [
    [0xe000, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
    [0xe034, '1234567890'],
    [0xe042, '%'],
    [0xe044, '()−=+'],
    [0xe04f, ':'],
    [0xe052, ','],
    [0xe055, '<>'],
    [0xe0e5, 'abcdefghijklmnopqrstuvwxyz']
  ].flatMap(([first, letters]) =>
    [...String(letters)].map((letter, at) => [
      String.fromCharCode(Number(first) + at),
      letter.replace('<', '&lt;').replace('>', '&gt;')
    ])
  )
)

/** Writes formulas in letters that any font has: their own font comes only with Hangul itself. */
export const plainFormulas = (svg: string): string =>
  svg.replace(/ font-family="[^"]*">([\uE000-\uE0FE])<\/text>/g, (whole, own: string) => {
    const letter = FORMULA_LETTERS.get(own)
    if (!letter) return whole
    const style = /[a-z]$/i.test(letter) ? ' font-style="italic"' : ''
    return ` font-family="Cambria,'STIX Two Text','Times New Roman',serif"${style}>${letter}</text>`
  })

/** Gives the ids of a page names of their own: every page is in the one document. */
export const ownIds = (svg: string, page: number): string =>
  svg
    .replace(/(\sid=")([^"]+)"/g, `$1p${page}-$2"`)
    .replace(/url\((&quot;|&apos;|')?#/g, `url($1#p${page}-`)
    .replace(/(\shref="|xlink:href=")#/g, `$1#p${page}-`)

/** Names long lists of fonts once, for all the letters that use them. */
export function shareFonts(svg: string): { svg: string; css: string } {
  const names = new Map<string, string>()
  const shared = svg.replace(
    /(<t(?:ext|span)\b[^>]*?) font-family="([^"]*)"/g,
    (whole, start, list) => {
      const fonts = decodeEntities(list)
      // A class of its own is a chart's; and nothing of the file may end the rule.
      if (/\sclass=/.test(start) || /[{};<>\\]/.test(fonts)) return whole
      if (!names.has(fonts)) names.set(fonts, `f${names.size}`)
      return `${start} class="${names.get(fonts)}"`
    }
  )
  const css = [...names].map(([fonts, name]) => `.${name}{font-family:${fonts}}`).join('\n')
  return { svg: shared, css }
}
