/** The part of a pdf.js text item this needs; its marked-content items have none of it. */
interface PlacedText {
  str: string
  /** The last two are its left edge and its baseline. */
  transform: number[]
  width: number
  height: number
  hasEOL: boolean
}

interface Node<T> {
  item: T
  text?: PlacedText
  prev?: Node<T>
  next?: Node<T>
}

const BAND = 8
/** Pieces of one line are closer than this many letter heights; columns are not. */
const REACH = 0.8
/** The most a footer is high, in points: two or three small lines. */
const FOOTER = 30

const left = (text: PlacedText): number => text.transform[4]
const right = (text: PlacedText): number => text.transform[4] + text.width
const upright = ({ transform: [a, b, c] }: PlacedText): boolean => a > 0 && !b && !c

/** How far `after` starts from the end of `before` on the same line; null if it is not next to it. */
function gap(before: PlacedText, after: PlacedText): number | null {
  const height = Math.max(before.height, after.height)
  // Half a letter up or down: a superscript still belongs to the line.
  if (Math.abs(before.transform[5] - after.transform[5]) > height / 2) return null
  const distance = Math.abs(left(after) - right(before))
  return distance <= height * REACH ? distance : null
}

/**
 * A PDF lists its text in the order it was drawn. Chromium draws a page's formulas after
 * all its other text, so a selection, a search or a prompt would skip them. This moves a
 * piece that does not go on from the one before it to the text it touches on its line.
 */
export function inReadingOrder<T extends object>(items: readonly T[]): T[] {
  const head: Node<T> = { item: undefined as never }
  let tail = head
  let previous: Node<T> | undefined
  const bands = new Map<number, Node<T>[]>()

  const insertAfter = (at: Node<T>, node: Node<T>): void => {
    node.prev = at
    node.next = at.next
    if (at.next) at.next.prev = node
    else tail = node
    at.next = node
  }
  const endLine = (node: Node<T>, hasEOL: boolean): void => {
    if (!node.text || node.text.hasEOL === hasEOL) return
    node.item = { ...node.item, hasEOL }
    node.text = node.item as unknown as PlacedText
  }

  for (const item of items) {
    const node: Node<T> = { item }
    if ('str' in item) node.text = item as unknown as PlacedText
    const text = node.text
    if (!text || !text.str.trim() || !upright(text)) {
      // Spaces go with the piece before them, wherever that went; a line does not end there.
      const at = previous ?? tail
      const moved = at !== tail
      insertAfter(at, node)
      if (moved) endLine(node, false)
      if (previous) previous = node
      continue
    }
    const band = Math.floor(text.transform[5] / BAND)
    let lastText = previous
    while (lastText?.text && !lastText.text.str.trim()) lastText = lastText.prev
    const goesOn = lastText?.text && gap(lastText.text, text) !== null

    let best: { node: Node<T>; before: boolean; distance: number } | undefined
    if (!goesOn)
      for (const near of [band - 1, band, band + 1])
        for (const other of bands.get(near) ?? [])
          for (const before of [false, true]) {
            const distance = before ? gap(text, other.text!) : gap(other.text!, text)
            if (distance !== null && distance < (best?.distance ?? Infinity))
              best = { node: other, before, distance }
          }

    if (goesOn && previous) {
      const moved = previous !== tail
      const ended = Boolean(previous.text?.hasEOL)
      insertAfter(previous, node)
      if (moved) {
        endLine(previous, false)
        endLine(node, ended)
      }
    } else if (best?.before) {
      insertAfter(best.node.prev!, node)
      endLine(node, false)
    } else if (best) {
      let at = best.node
      // pdf.js made one space of the hole this goes in. It belongs before it, if there is room.
      if (at.next?.text?.str === ' ' && left(text) - right(at.text!) > text.height * 0.15)
        at = at.next
      const ended = Boolean(at.text?.hasEOL)
      insertAfter(at, node)
      endLine(at, false)
      endLine(node, ended)
    } else insertAfter(tail, node)

    previous = node
    const list = bands.get(band)
    if (list) list.push(node)
    else bands.set(band, [node])
  }

  const ordered: T[] = []
  for (let node = head.next; node; node = node.next) ordered.push(node.item)
  return footerLast(ordered)
}

/** A page's footer can be drawn before the page: what comes first and lies below all the rest. */
function footerLast<T extends object>(items: T[]): T[] {
  const baseline = (item: T): number | undefined =>
    'str' in item && (item as unknown as PlacedText).str.trim()
      ? (item as unknown as PlacedText).transform[5]
      : undefined
  // lowest[i]: the lowest baseline from item i on.
  const lowest = new Array<number>(items.length + 1).fill(Infinity)
  for (let i = items.length - 1; i >= 0; i--)
    lowest[i] = Math.min(lowest[i + 1], baseline(items[i]) ?? Infinity)
  let highest = -Infinity
  let end = 0
  for (let i = 0; i < items.length && lowest[i + 1] < Infinity; i++) {
    // Text that runs up the paper starts low without being a footer.
    if (baseline(items[i]) !== undefined && !upright(items[i] as unknown as PlacedText)) break
    highest = Math.max(highest, baseline(items[i]) ?? -Infinity)
    if (highest - lowest[0] > FOOTER) break
    // Up to the end of its line, so its line break moves with it.
    if (highest < lowest[i + 1] && !isBlank(items[i + 1])) end = i + 1
  }
  if (!end) return items
  const body = items.slice(end)
  body.push({ ...body.pop()!, hasEOL: true })
  return [...body, ...items.slice(0, end)]
}

const isBlank = (item: object): boolean =>
  'str' in item && !(item as unknown as PlacedText).str.trim()
