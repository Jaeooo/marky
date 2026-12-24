import { CHUNK_LINES, lineNumbers, type LineTarget } from './lines'

const MARK_MS = 2000

/** Where lines are on screen, in the blocks that CodeLines.tsx draws. */
interface LineRect {
  top: number
  height: number
}

const chunksOf = (file: Element): HTMLElement[] => [
  ...file.querySelectorAll<HTMLElement>('.code-chunk')
]
const firstLine = (chunk: HTMLElement): number => Number(chunk.dataset.line)
const lineCount = (chunk: HTMLElement): number => Number(chunk.dataset.lines)

export function lastLine(file: Element): number {
  const chunk = chunksOf(file).at(-1)
  return chunk ? firstLine(chunk) + lineCount(chunk) - 1 : 1
}

/** The first character of every line in a chunk: its text node and place in it. */
function lineStarts(chunk: HTMLElement): [node: Text, offset: number][] {
  const starts: [Text, number][] = []
  const walker = document.createTreeWalker(chunk, NodeFilter.SHOW_TEXT)
  let starting = true
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data
    let at = 0
    while (at < text.length) {
      // The CR of an empty CRLF line reports the row above.
      if (starting) starts.push([node, text.startsWith('\r\n', at) ? at + 1 : at])
      const newline = text.indexOf('\n', at)
      starting = newline >= 0
      if (!starting) break
      at = newline + 1
    }
  }
  return starts
}

/** Top and height of every line in a chunk; a wrapped line is several rows high. */
function lineRects(chunk: HTMLElement): LineRect[] {
  const range = document.createRange()
  const box = chunk.getBoundingClientRect()
  const rects: LineRect[] = lineStarts(chunk).map(([node, offset]) => {
    range.setStart(node, offset)
    range.setEnd(node, offset + 1)
    // The letters' box is centered in the row.
    const { top, height } = range.getBoundingClientRect()
    return { top: top + height / 2, height: 0 }
  })
  const row = rowHeight(chunk)
  rects.forEach((rect) => (rect.top -= row / 2))
  rects.forEach((rect, i) => (rect.height = (rects[i + 1]?.top ?? box.bottom) - rect.top))
  return rects
}

/** The document's zoom: rects have it, styles do not. */
const zoomOf = (chunk: HTMLElement): number => chunk.currentCSSZoom

function rowHeight(chunk: HTMLElement): number {
  return parseFloat(getComputedStyle(chunk).lineHeight) * zoomOf(chunk)
}

/** Index of the chunk at a height of the window, or the nearest. */
function chunkAt(chunks: HTMLElement[], y: number): number {
  let low = 0
  let high = chunks.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (chunks[middle].getBoundingClientRect().bottom <= y) low = middle + 1
    else high = middle
  }
  return low
}

export function lineAt(file: Element, y: number): number {
  const chunks = chunksOf(file)
  const chunk = chunks[chunkAt(chunks, y)]
  const index = lineRects(chunk).findIndex(({ top, height }) => top + height > y + 1)
  return firstLine(chunk) + (index < 0 ? lineCount(chunk) - 1 : index)
}

export function lineRect(file: Element, line: number): LineRect {
  const chunk = chunksOf(file)[Math.floor((line - 1) / CHUNK_LINES)]
  return lineRects(chunk)[line - firstLine(chunk)]
}

/**
 * Wrapped lines take as many rows as they need, so their numbers are spaced from what is on
 * screen: only near the window, before each frame that shows new lines.
 */
export function numberWrappedLines(file: Element, scroller: Element): () => void {
  const chunks = chunksOf(file)
  let done = new Set<HTMLElement>()
  const update = (): void => {
    const view = scroller.getBoundingClientRect()
    const near = chunks
      .slice(
        chunkAt(chunks, view.top - view.height / 2),
        chunkAt(chunks, view.bottom + view.height / 2) + 1
      )
      .filter((chunk) => !done.has(chunk))
    // All reading comes before all writing: one layout.
    const numbers = near.map((chunk) => {
      const row = rowHeight(chunk)
      const rows = lineRects(chunk).map(({ height }) => Math.max(1, Math.round(height / row)))
      return lineNumbers({ line: firstLine(chunk), lines: lineCount(chunk) }, rows)
    })
    near.forEach((chunk, i) => {
      chunk.dataset.rows = numbers[i]
      done.add(chunk)
    })
  }
  const resize = new ResizeObserver(() => {
    done = new Set()
    update()
  })
  resize.observe(file)
  scroller.addEventListener('scroll', update, { passive: true })
  update()
  return () => {
    resize.disconnect()
    scroller.removeEventListener('scroll', update)
  }
}

/** The character at a column, counted from 1; past the line's end, the end. */
function columnRect(chunk: HTMLElement, index: number, column: number): DOMRect {
  const walker = document.createTreeWalker(chunk, NodeFilter.SHOW_TEXT)
  const start = lineStarts(chunk)[index]
  let node = start[0]
  let offset = start[1]
  walker.currentNode = node
  for (let left = column - 1; left > 0 && node.data[offset] !== '\n'; left--) {
    if (++offset < node.length) continue
    const next = walker.nextNode() as Text | null
    if (!next) break
    node = next
    offset = 0
  }
  const range = document.createRange()
  range.setStart(node, offset)
  range.setEnd(node, Math.min(offset + 1, node.length))
  return range.getBoundingClientRect()
}

/** Brings a line to the middle of the window and marks it, and its column, for a moment. */
export function goToLine(file: Element, scroller: Element, target: LineTarget): void {
  const line = Math.min(target.line, lastLine(file))
  const view = scroller.getBoundingClientRect()
  const found = lineRect(file, line)
  // A line higher than the window shows from its start.
  scroller.scrollTop += found.top - view.top - Math.max(0, view.height - found.height) / 2

  const pre = file.querySelector('pre')
  const mark = file.querySelector<HTMLElement>('.code-line-mark')
  if (!pre || !mark) return
  const chunk = chunksOf(file)[Math.floor((line - 1) / CHUNK_LINES)]
  const rect = (): DOMRect => columnRect(chunk, line - firstLine(chunk), target.column ?? 1)
  const bounds = pre.getBoundingClientRect()
  const zoom = zoomOf(chunk)
  const numbers = parseFloat(getComputedStyle(chunk).paddingLeft) * zoom
  if (rect().left < bounds.left + numbers) pre.scrollLeft = 0
  if (rect().left > bounds.right - numbers)
    pre.scrollLeft += (rect().left - bounds.left - bounds.width / 2) / zoom

  // Within the file's box, so the mark scrolls with it.
  const box = file.getBoundingClientRect()
  const { top, height } = lineRect(file, line)
  mark.style.top = `${(top - box.top) / zoom}px`
  mark.style.height = `${height / zoom}px`
  const caret = mark.firstElementChild as HTMLElement
  const place = rect()
  caret.hidden = target.column === undefined
  caret.style.left = `${(place.left - box.left) / zoom}px`
  caret.style.top = `${(place.top - top) / zoom}px`
  caret.style.height = `${place.height / zoom}px`
  mark.getAnimations().forEach((animation) => animation.cancel())
  mark.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], MARK_MS)
}
