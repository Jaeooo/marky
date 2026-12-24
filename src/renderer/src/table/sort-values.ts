/** Sizes of units that are written in one column side by side, by family. */
const UNITS: Record<string, number>[] = [
  { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15 },
  { b: 1, kib: 2 ** 10, mib: 2 ** 20, gib: 2 ** 30, tib: 2 ** 40 },
  { nm: 1e-9, µm: 1e-6, μm: 1e-6, mm: 1e-3, cm: 1e-2, m: 1, km: 1e3 },
  { mg: 1e-3, g: 1, kg: 1e3, t: 1e6 },
  { ns: 1e-9, µs: 1e-6, μs: 1e-6, ms: 1e-3, s: 1, sec: 1, min: 60, h: 3600 },
  { ns: 1e-9, ms: 1e-3, 초: 1, 분: 60, 시간: 3600, 일: 86400 }
]
const KOREAN: Record<string, number> = { 천: 1e3, 만: 1e4, 억: 1e8, 조: 1e12 }
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const EMPTY = /^(?:[-–—.]*|n\/a|없음)$/i

interface Amount {
  value: number
  unit: string
}

/** A number, with a sign or currency before it and a unit after it: "₩1,234", "12.5%", "3 cm". */
export function parseAmount(text: string): Amount | null {
  const match =
    /^[~≈약<>≤≥]?\s*([+\-−]?)\s*(?:[$€£¥₩]|US\$)?\s*([+\-−]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(e[+-]?\d+)?\s*(.*)$/iu.exec(
      text
    )
  if (!match) return null
  let value = Number(match[3].replaceAll(',', '') + (match[4] ?? ''))
  let unit = match[5]
  // 1억 2,000만 원
  const scale = /^([천만억조])\s*(.*)$/u.exec(unit)
  if (scale) {
    value *= KOREAN[scale[1]]
    unit = scale[2]
    const rest = /^\d/.test(unit) ? parseAmount(unit) : null
    if (rest) {
      value += rest.value
      unit = rest.unit
    }
  }
  // More digits: a range, a version, a time or a code, which natural text order serves better.
  if (/\d/.test(unit)) return null
  const negative = /[-−]/.test(match[1] + match[2])
  return { value: negative ? -value : value, unit: unit.trim().toLowerCase() }
}

/** The date as a number that sorts, without the time zones of Date. */
export function parseDate(text: string): number | null {
  const day = (y: string | number, m: string | number, d: string | number = 0): number | null =>
    Number(m) >= 1 && Number(m) <= 12 && Number(d) <= 31
      ? Number(y) * 372 + (Number(m) - 1) * 31 + Number(d)
      : null
  const time = /[\sT](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(text)
  const add = (date: number | null): number | null =>
    date === null || !time
      ? date
      : date + (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) / 86400
  // What may follow a date: a weekday, a time.
  const end = '(?:\\s*\\([^)]*\\))?(?:[\\sT]+\\d{1,2}:\\d{2}.*)?$'
  const match = (pattern: string): RegExpExecArray | null =>
    new RegExp(`^${pattern}${end}`, 'iu').exec(text)
  let m = match('(\\d{4})\\s?([-./])\\s?(\\d{1,2})(?:\\s?\\2\\s?(\\d{1,2})\\.?)?')
  // "2026.5" alone may be a plain number.
  if (m && (m[4] || m[2] !== '.')) return add(day(m[1], m[3], m[4]))
  m = match('(?:(\\d{4})년\\s*)?(\\d{1,2})월(?:\\s*(\\d{1,2})일)?')
  if (m) return add(day(m[1] ?? 0, m[2], m[3]))
  m = match('(\\d{1,2})/(\\d{1,2})/(\\d{4})')
  if (m) return add(Number(m[1]) > 12 ? day(m[3], m[2], m[1]) : day(m[3], m[1], m[2]))
  const month = (name: string): number => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1
  const names = '(' + MONTHS.map((name) => name + '[a-z]*').join('|') + ')\\.?'
  m = match(`${names}\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?`)
  if (m) return add(day(m[3] ?? 0, month(m[1]), m[2]))
  m = match(`(\\d{1,2})\\s+${names}(?:\\s+(\\d{4}))?`)
  return m ? add(day(m[3] ?? 0, month(m[2]), m[1])) : null
}

/** One number for each cell when the column holds dates or amounts; null for the odd ones. */
function numbersOf(cells: string[]): (number | null)[] | null {
  const filled = cells.filter((cell) => !EMPTY.test(cell)).length
  // One odd cell in five, such as "미정", does not make a column of numbers a column of text.
  const most = (values: unknown[]): boolean =>
    filled > 0 && values.filter((value) => value !== null).length >= filled * 0.8
  const dates = cells.map(parseDate)
  if (most(dates)) return dates
  const amounts = cells.map(parseAmount)
  if (!most(amounts)) return null
  const units = new Set(amounts.flatMap((amount) => (amount?.unit ? [amount.unit] : [])))
  const family = UNITS.find((sizes) => [...units].every((unit) => unit in sizes))
  return amounts.map((amount) => amount && amount.value * (family?.[amount.unit] ?? 1))
}

/**
 * The rows' order for one column, as indexes. Equal rows keep the order of the document;
 * empty cells come last both ways.
 */
export function sortedOrder(cells: string[], descending: boolean): number[] {
  const texts = cells.map((cell) => cell.trim())
  const numbers = numbersOf(texts)
  const text = new Intl.Collator(['ko', 'en'], { numeric: true, sensitivity: 'base' })
  const rank = (i: number): number =>
    EMPTY.test(texts[i]) ? 2 : numbers && numbers[i] === null ? 1 : 0
  return texts
    .map((_, i) => i)
    .sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b)
      if (rank(a) === 2) return 0
      const order =
        numbers && rank(a) === 0 ? numbers[a]! - numbers[b]! : text.compare(texts[a], texts[b])
      return descending ? -order : order
    })
}
