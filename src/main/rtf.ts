import { escapeHtml } from './html-text'

// RTF as HTML. The libraries for it lose Korean, Japanese and Chinese letters.
// shortcut: no tables inside tables, WMF and EMF pictures, headers or footers.

/** Fonts of signs: their letters are in Unicode's private part, where the fonts have them too. */
const SYMBOL = 'symbol'
/** The signs before list entries, as characters that every font has. */
const SIGNS: Record<string, string> = {
  '\uf096': '–',
  '\uf0b7': '•',
  '\uf0a7': '▪',
  '\uf0d8': '➢',
  '\uf0fc': '✓'
}

/** 0x80 to 0x9f of windows-1252, which the TextDecoder of Node leaves as they are. */
const WESTERN = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ'

function decode(bytes: number[], page: string): string {
  if (page === SYMBOL) return String.fromCharCode(...bytes.map((byte) => 0xf000 + byte))
  const text = new TextDecoder(page).decode(Buffer.from(bytes))
  return page === 'windows-1252'
    ? text.replace(/[\x80-\x9f]/g, (letter) => WESTERN[letter.charCodeAt(0) - 0x80])
    : text
}

/** Code pages by a font's \fcharset, and by \ansicpg. */
const CHARSETS: Record<number, string> = {
  2: SYMBOL,
  128: 'shift_jis',
  129: 'euc-kr',
  134: 'gbk',
  136: 'big5',
  161: 'windows-1253',
  162: 'windows-1254',
  163: 'windows-1258',
  177: 'windows-1255',
  178: 'windows-1256',
  186: 'windows-1257',
  204: 'windows-1251',
  222: 'windows-874',
  238: 'windows-1250'
}
const PAGES: Record<number, string> = {
  932: 'shift_jis',
  936: 'gbk',
  949: 'euc-kr',
  950: 'big5',
  874: 'windows-874',
  65001: 'utf-8'
}

const SYMBOLS: Record<string, string> = {
  tab: '\t',
  emdash: '—',
  endash: '–',
  bullet: '•',
  lquote: '‘',
  rquote: '’',
  ldblquote: '“',
  rdblquote: '”',
  enspace: '\u2002',
  emspace: '\u2003',
  '~': '\u00a0',
  _: '\u2011',
  '-': '\u00ad',
  '{': '{',
  '}': '}',
  '\\': '\\'
}

/** Groups that hold no words of the document. */
const SKIPPED = new Set(
  'stylesheet info header headerl headerr headerf footer footerl footerr footerf pict objdata nonshppict shprslt fontemb fontfile filetbl listtable listoverridetable revtbl rsidtbl themedata datastore xmlnstbl latentstyles annotation atnid atnauthor atndate falt panose ftnsep ftnsepc ftncn aftnsep aftnsepc aftncn'.split(
    ' '
  )
)
/** Groups marked as ones to skip when unknown, that are known here. */
const KNOWN = new Set(['shppict', 'shpinst', 'fldinst'])

interface Link {
  code: string
}

interface State {
  /** Where text goes: the document, a table of the file, or nowhere. */
  to: 'body' | 'fonts' | 'colours' | 'link' | 'picture' | 'shape' | 'nowhere'
  /** Characters after \u that say the same for older readers. */
  fallback: number
  font: number
  /** The font of the East Asian letters, when it is another one. */
  wide?: number
  mode?: 'low' | 'wide'
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  hidden?: boolean
  raised?: 'super' | 'sub'
  size: number
  colour: number
  back: number
  link?: Link
}

interface Paragraph {
  align?: string
  left: number
  first: number
  before: number
  after: number
  level?: number
  inTable?: boolean
}

interface Cell {
  right: number
  html: string
  /** Goes on from the cell above it, or to the left. */
  below?: boolean
  beside?: boolean
  back: number
  line?: boolean
}

interface Row {
  left: number
  line?: boolean
  cells: Cell[]
}

const PLAIN = { size: 24, colour: 0, back: 0 }
const paragraph = (): Paragraph => ({ left: 0, first: 0, before: 0, after: 0 })
const points = (twips: number): string => `${twips / 20}pt`

/** Columns end where any row has a border, so rows with other widths line up as in Word. */
function table(rows: Row[], colour: (index: number) => string | undefined): string {
  const edges = [...new Set(rows.flatMap((row) => row.cells.map((cell) => cell.right)))].sort(
    (a, b) => a - b
  )
  const at = (right: number): number => edges.indexOf(right)
  const start = Math.min(...rows.map((row) => row.left))
  const columns = edges.map(
    (edge, index) =>
      `<col style="width:${points(Math.max(0, edge - (edges[index - 1] ?? start)))}">`
  )
  const lines = rows.map((row, line) => {
    let from = -1
    return row.cells
      .map((cell) => {
        const span = at(cell.right) - from
        from = at(cell.right)
        if (cell.below || span < 1) return ''
        let height = 1
        while (rows[line + height]?.cells.some((next) => next.below && next.right === cell.right))
          height++
        const back = colour(cell.back)
        return `<td${cell.line || row.line ? ' class="line"' : ''}${span > 1 ? ` colspan="${span}"` : ''}${height > 1 ? ` rowspan="${height}"` : ''}${back ? ` style="background:${back}"` : ''}>${cell.html}</td>`
      })
      .join('')
  })
  return `<table><colgroup>${columns.join('')}</colgroup>${lines.map((line) => `<tr>${line}</tr>`).join('')}</table>`
}

/** The body of an HTML page with the text, styles, tables and pictures of an RTF file. */
export function rtfHtml(data: Buffer): string {
  const source = data.toString('latin1')
  const fonts = new Map<number, { name: string; charset?: string }>()
  const colours: (string | undefined)[] = []
  /** The heading styles, by number. Word calls them so in every language. */
  const levels = new Map(
    [...source.matchAll(/\{\\s(\d+)\\[^;]*?\bheading ([1-6]);/gi)].map(([, id, level]) => [
      Number(id),
      Number(level) - 1
    ])
  )
  let page = 'windows-1252'
  let state: State = { to: 'body', fallback: 1, font: -1, ...PLAIN }
  const stack: { state: State; format: Paragraph }[] = []

  let bytes: number[] = []
  let skip = 0
  let runs = ''
  let open: { style: string; href: string } | undefined
  let format = paragraph()
  /** What the document, or the cell being filled, holds so far. */
  let blocks = ''
  let out = ''
  let rows: Row[] = []
  let filled: string[] = []
  let row: Row = { left: 0, cells: [] }
  let next: Partial<Cell> = {}
  /** Whose border the words about borders are for. */
  let border: { line?: boolean } | undefined
  const notes: string[] = []
  const noteStarts: { depth: number; runs: string; blocks: string; open: typeof open }[] = []

  let rgb: number[] | undefined
  const noPicture = { width: 0, height: 0, across: 1, down: 1, hex: '' }
  let picture: typeof noPicture & { type?: string; binary?: Buffer } = noPicture

  const colour = (index: number): string | undefined => (index > 0 ? colours[index] : undefined)

  function charset(): string {
    const own = fonts.get(state.wide ?? state.font)?.charset
    // Korean programs write Korean letters in fonts that they call Western.
    return own ?? page
  }

  function closeRun(): void {
    if (open) runs += open.href ? '</a></span>' : '</span>'
    open = undefined
  }

  function put(html: string): void {
    if (state.hidden) return
    // The names end with the ";" that closes them, and a quote would end the style.
    const name = fonts.get(state.font)?.name.split(';')[0].replace(/['\\]/g, '').trim()
    const lines = [state.underline && 'underline', state.strike && 'line-through'].filter(Boolean)
    const back = colour(state.back)
    const ink = colour(state.colour)
    const style = [
      name && `font-family:'${name}'`,
      `font-size:${state.size / 2}pt`,
      state.bold && 'font-weight:bold',
      state.italic && 'font-style:italic',
      lines.length && `text-decoration:${lines.join(' ')}`,
      state.raised && `vertical-align:${state.raised}`,
      ink && `color:${ink}`,
      back && `background:${back}`
    ]
      .filter(Boolean)
      .join(';')
    const href = /HYPERLINK\s+"((?:https?:|mailto:)[^"]*)"/i.exec(state.link?.code ?? '')?.[1] ?? ''
    if (open?.style !== style || open.href !== href) {
      closeRun()
      runs += `<span style="${escapeHtml(style)}">${href ? `<a href="${escapeHtml(href)}">` : ''}`
      open = { style, href }
    }
    runs += html
  }

  function write(text: string): void {
    if (state.to === 'body')
      put(escapeHtml(text.replace(/[\uf096-\uf0fc]/g, (sign) => SIGNS[sign] ?? sign)))
    else if (state.to === 'link' && state.link) state.link.code += text
    else if (state.to === 'fonts') {
      const font = fonts.get(state.font)
      // A name can go on after its ";" with nothing but the end of the group.
      if (font && !font.name.includes(';')) font.name += text
    }
  }

  function flush(): void {
    if (!bytes.length) return
    const text = decode(bytes, charset())
    bytes = []
    write(text)
  }

  function endParagraph(): void {
    closeRun()
    const { align, left, first, before, after, level } = format
    const style = [
      align && `text-align:${align}`,
      left && `margin-left:${points(left)}`,
      first && `text-indent:${points(first)}`,
      before && `margin-top:${points(before)}`,
      after && `margin-bottom:${points(after)}`
    ]
      .filter(Boolean)
      .join(';')
    const name = level === undefined || !runs || format.inTable ? 'p' : `h${level + 1}`
    blocks += `<${name}${style ? ` style="${style}"` : ''}>${runs || '<br>'}</${name}>\n`
    runs = ''
  }

  function endTable(): void {
    if (rows.length) out += table(rows, colour)
    rows = []
  }

  function endCell(): void {
    if (runs || !blocks) endParagraph()
    filled.push(blocks)
    blocks = ''
  }

  function endRow(): void {
    let last = row.left
    const cells = filled.map((html, index): Cell => {
      const cell = row.cells[index]
      last = cell?.right ?? last + 1440
      return { ...cell, back: cell?.back ?? 0, right: last, html }
    })
    // A cell that was joined to the one on its left only makes that one wider.
    for (let index = cells.length - 1; index > 0; index--)
      if (cells[index].beside) {
        cells[index - 1].right = cells[index].right
        cells[index - 1].html += cells[index].html.replace(/<p[^>]*><br><\/p>\n/g, '')
        cells.splice(index, 1)
      }
    if (cells.length) rows.push({ ...row, cells })
    filled = []
  }

  /** What stands before a paragraph outside a table is complete. */
  function settle(): void {
    if (noteStarts.length || format.inTable || filled.length) return
    endTable()
    out += blocks
    blocks = ''
  }

  function endPicture(): void {
    const { type, width, height, across, down, hex, binary } = picture
    const content = binary ?? Buffer.from(hex, 'hex')
    if (!type || !content.length) return
    const size =
      width && height
        ? ` style="width:${points(width * across)};height:${points(height * down)}"`
        : ''
    put(`<img alt="" src="data:image/${type};base64,${content.toString('base64')}"${size}>`)
  }

  function endGroup(): void {
    flush()
    const ended = state
    // A list's number stands in a group with a paragraph style of its own.
    ;({ state, format } = stack.pop() ?? { state, format })
    if (ended.to === 'picture' && state.to !== 'picture') endPicture()
    if (noteStarts.at(-1)?.depth === stack.length) {
      if (runs) endParagraph()
      const before = noteStarts.pop()!
      notes.push(blocks)
      ;({ runs, blocks, open } = before)
      put(`<sup>${notes.length}</sup>`)
    }
  }

  const flag = (value: number | undefined): boolean => value !== 0

  function control(word: string, value: number | undefined): void {
    const number = value ?? 0
    if (state.to === 'nowhere' || state.to === 'shape') return
    if (state.to === 'picture') {
      if (word === 'pngblip') picture.type = 'png'
      else if (word === 'jpegblip') picture.type = 'jpeg'
      else if (word === 'picwgoal') picture.width = number
      else if (word === 'pichgoal') picture.height = number
      else if (word === 'picscalex') picture.across = number / 100
      else if (word === 'picscaley') picture.down = number / 100
      return
    }
    if (state.to === 'colours') {
      const at = ['red', 'green', 'blue'].indexOf(word)
      if (at >= 0) (rgb ??= [0, 0, 0])[at] = number & 255
      return
    }
    if (SYMBOLS[word] !== undefined) return write(SYMBOLS[word])
    switch (word) {
      case 'ansicpg':
        page = PAGES[number] ?? (number >= 1250 && number <= 1258 ? `windows-${number}` : page)
        break
      case 'deff':
        state.font = number
        break
      case 'fonttbl':
        state.to = 'fonts'
        break
      case 'colortbl':
        state.to = 'colours'
        break
      case 'f':
        state.font = number
        state.wide = undefined
        if (state.to === 'fonts') fonts.set(number, { name: '' })
        break
      case 'fcharset': {
        const font = fonts.get(state.font)
        if (state.to === 'fonts' && font) font.charset = CHARSETS[number]
        break
      }
      case 'loch':
      case 'hich':
        state.mode = 'low'
        state.wide = undefined
        break
      case 'rtlch':
        state.mode = undefined
        break
      case 'dbch':
        state.mode = 'wide'
        break
      case 'af':
        if (state.mode === 'wide') state.wide = number
        break
      case 'uc':
        state.fallback = number
        break
      case 'u':
        write(String.fromCharCode(number & 0xffff))
        skip = state.fallback
        break
      case 'plain':
        state = { ...state, ...PLAIN, bold: false, italic: false, underline: false }
        state.strike = state.hidden = false
        state.raised = undefined
        break
      case 'b':
        state.bold = flag(value)
        break
      case 'i':
        state.italic = flag(value)
        break
      case 'ul':
      case 'uldb':
      case 'ulw':
      case 'uld':
        state.underline = flag(value)
        break
      case 'aul':
        // LibreOffice says it for each kind of letters, and not once for all.
        if (state.mode) state.underline = flag(value)
        break
      case 'ulnone':
        state.underline = false
        break
      case 'strike':
      case 'striked':
        state.strike = flag(value)
        break
      case 'v':
      case 'deleted':
        state.hidden = flag(value)
        break
      case 'super':
      case 'sub':
        state.raised = flag(value) ? word : undefined
        break
      case 'nosupersub':
        state.raised = undefined
        break
      case 'fs':
        if (number > 0) state.size = number
        break
      case 'cf':
        state.colour = number
        break
      case 'cb':
      case 'chcbpat':
      case 'highlight':
        state.back = number
        break
      case 'field':
        state.link = { code: '' }
        break
      case 'fldinst':
        state.to = 'link'
        break
      case 's':
        format.level = levels.get(number)
        break
      case 'pard':
        format = paragraph()
        border = undefined
        break
      case 'intbl':
        format.inTable = true
        break
      case 'qc':
        format.align = 'center'
        break
      case 'qr':
        format.align = 'right'
        break
      case 'qj':
        format.align = 'justify'
        break
      case 'li':
        format.left = number
        break
      case 'fi':
        format.first = number
        break
      case 'sb':
        format.before = number
        break
      case 'sa':
        format.after = number
        break
      case 'outlinelevel':
        format.level = number < 6 ? number : undefined
        break
      case 'line':
        put('<br>')
        break
      case 'par':
      case 'sect':
        endParagraph()
        settle()
        break
      case 'trowd':
        row = { left: 0, cells: [] }
        next = {}
        break
      case 'trleft':
        row.left = number
        break
      case 'trbrdrt':
      case 'trbrdrh':
      case 'trbrdrv':
        border = row
        break
      case 'clbrdrt':
      case 'clbrdrl':
      case 'clbrdrb':
      case 'clbrdrr':
        border = next
        break
      case 'brdrs':
      case 'brdrth':
      case 'brdrdb':
      case 'brdrdot':
      case 'brdrdash':
      case 'brdrhair':
        if (border) border.line = true
        break
      case 'clvmrg':
        next.below = true
        break
      case 'clmrg':
        next.beside = true
        break
      case 'clcbpat':
        next.back = number
        break
      case 'cellx':
        row.cells.push({ html: '', back: 0, ...next, right: number })
        next = {}
        break
      case 'cell':
        endCell()
        break
      case 'nestcell':
        write('\t')
        break
      case 'nestrow':
        endParagraph()
        break
      case 'row':
        endRow()
        break
      case 'footnote':
        noteStarts.push({ depth: stack.length - 1, runs, blocks, open })
        runs = blocks = ''
        open = undefined
        break
    }
  }

  const token = /([{}])|\\'([\da-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([^\\{}]+)/gi
  for (let match = token.exec(source); match; match = token.exec(source)) {
    const [, brace, hex, word, value, symbol, text] = match
    if (brace) {
      skip = 0
      flush()
      if (brace === '{') {
        stack.push({ state, format })
        state = { ...state }
        format = { ...format }
      } else endGroup()
    } else if (hex) {
      if (skip) skip--
      else if (state.to !== 'nowhere' && state.to !== 'picture') bytes.push(parseInt(hex, 16))
    } else if (text !== undefined) {
      if (state.to === 'nowhere' || state.to === 'shape') continue
      if (state.to === 'picture') {
        picture.hex += text.replace(/[^\da-f]/gi, '')
        continue
      }
      if (state.to === 'colours') {
        for (let at = text.indexOf(';'); at >= 0; at = text.indexOf(';', at + 1)) {
          colours.push(rgb && `rgb(${rgb.join(',')})`)
          rgb = undefined
        }
        continue
      }
      const shown = text.replace(/[\r\n]/g, '')
      const from = Math.min(skip, shown.length)
      skip -= from
      for (let at = from; at < shown.length; at++) bytes.push(shown.charCodeAt(at))
    } else if (symbol === '*') {
      // Some programs leave the mark in the middle of a group, where it means nothing.
      if (source[match.index - 1] !== '{') continue
      const [, name = ''] =
        /^\s*\\([a-z]+)/i.exec(source.slice(token.lastIndex, token.lastIndex + 40)) ?? []
      if (!KNOWN.has(name)) state.to = 'nowhere'
    } else if (word === 'bin') {
      const length = Number(value ?? 0)
      const start = token.lastIndex
      if (state.to === 'picture') picture.binary = data.subarray(start, start + length)
      token.lastIndex = start + length
    } else if (skip && word !== 'u') {
      skip--
    } else {
      flush()
      const name = word ?? (symbol === '\n' || symbol === '\r' ? 'par' : symbol)
      if (name === 'pict' && (state.to === 'body' || state.to === 'shape')) {
        state.to = 'picture'
        picture = { ...noPicture }
      } else if (name === 'shptxt' && state.to === 'shape') state.to = 'body'
      else if (name === 'shpinst' && state.to === 'body') state.to = 'shape'
      else if (SKIPPED.has(name)) state.to = 'nowhere'
      else control(name, value === undefined ? undefined : Number(value))
    }
  }
  flush()
  if (runs) endParagraph()
  if (filled.length) endRow()
  endTable()
  out += blocks
  if (notes.length)
    out += `<hr>${notes.map((note, index) => `<div class="note"><sup>${index + 1}</sup>${note}</div>`).join('')}`
  return out
}
