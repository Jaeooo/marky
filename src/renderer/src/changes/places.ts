import { foldedAt } from '../folding/fold-view'
import { buildTextIndex, rangeAt, type TextIndex } from '../highlights/text-index'
import { changedPart, kindOf, type Change, type ChangeKind } from './diff-lines'
import type { Source } from './source'

/** Where lines of the source are on screen. All heights are the window's. */
interface Span {
  top: number
  bottom: number
}

export interface Mark extends Span {
  kind: ChangeKind
  /** Lines that are gone, for a removal. */
  lines: number
}

/** A block of the document and its lines in the source, counted from 0, `end` not included. */
interface Block {
  element: HTMLElement
  start: number
  end: number
  /** Index after the last block inside it. */
  next: number
}

/** The lines of a code block or file, found in its text whatever elements hold it. */
class CodeLines {
  private starts: [Text, number][] = []
  private range = document.createRange()
  private all?: TextIndex

  constructor(private code: Element) {
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT)
    let starting = true
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node as Text).data
      for (let at = 0; at < text.length;) {
        if (starting) this.starts.push([node as Text, at])
        const newline = text.indexOf('\n', at)
        starting = newline >= 0
        at = starting ? newline + 1 : text.length
      }
    }
  }

  get count(): number {
    return this.starts.length
  }

  private rect(node: Text, at: number): DOMRect {
    this.range.setStart(node, at)
    this.range.setEnd(node, at + 1)
    return this.range.getBoundingClientRect()
  }

  private rowOf(index: number): DOMRect {
    if (!this.count) return this.code.getBoundingClientRect()
    const [node, offset] = this.starts[Math.max(0, Math.min(index, this.count - 1))]
    // The CR of an empty CRLF line reports the row above.
    return this.rect(node, node.data.startsWith('\r\n', offset) ? offset + 1 : offset)
  }

  top(index: number): number {
    return this.rowOf(index).top
  }

  bottom(index: number): number {
    const { bottom } = this.rowOf(index)
    // A wrapped line ends in a lower row: where its line break is.
    const next = this.starts[index + 1]
    if (next && next[1] > 0) return Math.max(bottom, this.rect(next[0], next[1] - 1).bottom)
    return next ? bottom : Math.max(bottom, this.code.getBoundingClientRect().bottom)
  }

  /** The line at a height of the window: the last one that starts above it. */
  at(y: number): number {
    let low = 0
    let high = this.count - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (this.top(middle) <= y) low = middle
      else high = middle - 1
    }
    return low
  }

  text(index: number, start: number, end: number): Range | null {
    if (index >= this.count) return null
    const all = (this.all ??= buildTextIndex(this.code))
    const [node, offset] = this.starts[index]
    const from = all.starts[all.nodes.indexOf(node)] + offset
    return rangeAt(all, from + start, from + end)
  }
}

function blocksOf(article: HTMLElement): Block[] {
  const blocks = [...article.querySelectorAll<HTMLElement>('[data-source-lines]')].map(
    (element) => {
      const [start, end] = element.dataset.sourceLines!.split('-').map(Number)
      return { element, start: start - 1, end, next: 0 }
    }
  )
  const open: Block[] = []
  blocks.forEach((block, i) => {
    while (open.length && !open.at(-1)!.element.contains(block.element)) open.pop()!.next = i
    open.push(block)
  })
  for (const block of open) block.next = blocks.length
  return blocks
}

/** A block in a closed <details> shows as that, one in a folded section as its heading. */
function boxOf(element: Element): DOMRect {
  const closed =
    element.tagName !== 'SUMMARY' && element.parentElement?.closest('details:not([open])')
  return (closed || foldedAt(element) || element).getBoundingClientRect()
}

export class Places {
  private blocks: Block[]
  private readonly code = new Map<Element, CodeLines>()
  /** A code or text file: one block, whose lines are the source's. */
  private file: Element | null

  constructor(
    article: HTMLElement,
    private source: Source
  ) {
    this.file = source.file ? article.querySelector('pre') : null
    this.blocks = this.file ? [] : blocksOf(article)
  }

  private codeLines(pre: Element): CodeLines {
    let lines = this.code.get(pre)
    if (!lines) this.code.set(pre, (lines = new CodeLines(pre)))
    return lines
  }

  /** Lines in a fenced block come one later than the block itself. */
  private firstCodeLine({ element, start, end }: Block): number {
    return end - start > this.codeLines(element).count ? start + 1 : start
  }

  mark(change: Change): Mark | null {
    const lines = change.oldEnd - change.oldStart
    const kind = kindOf(change)
    const { start, end } = change
    if (this.file) {
      const code = this.codeLines(this.file)
      if (kind === 'removed') {
        const y = start < code.count ? code.top(start) : code.bottom(code.count - 1)
        return { kind, lines, top: y, bottom: y }
      }
      return { kind, lines, top: code.top(start), bottom: code.bottom(end - 1) }
    }

    const touches = (block: Block): boolean =>
      kind === 'removed'
        ? block.start < start && block.end > start
        : block.start < end && block.end > start
    let top = Infinity
    let bottom = -Infinity
    for (let i = 0; i < this.blocks.length; i++) {
      const block = this.blocks[i]
      if (!touches(block)) continue
      const code = block.element.tagName === 'PRE'
      const box = boxOf((code && block.element.closest('.code-block')) || block.element)
      if (block.start >= start) top = Math.min(top, box.top)
      if (block.start >= start && block.end <= end) {
        bottom = Math.max(bottom, box.bottom)
        i = block.next - 1
        continue
      }
      const inside = this.blocks.slice(i + 1, block.next)
      if (inside.some(touches)) continue
      if (code) {
        const first = this.firstCodeLine(block)
        const text = this.codeLines(block.element)
        const from = Math.max(start, first) - first
        const to = Math.min(end - first, text.count)
        if (kind === 'removed') {
          const y = from < text.count ? text.top(from) : text.bottom(from)
          return { kind, lines, top: y, bottom: y }
        }
        if (from < to) {
          top = Math.min(top, text.top(from))
          bottom = Math.max(bottom, text.bottom(to - 1))
          continue
        }
      } else if (kind === 'removed' && inside.length) continue
      // What follows inside the block, such as the list under a list item, did not change.
      const next = inside.find((block) => block.start >= end)
      top = Math.min(top, box.top)
      bottom = Math.max(bottom, next ? boxOf(next.element).top : box.bottom)
    }
    // A line taken out of a paragraph changed the paragraph.
    if (bottom > top) return { kind: kind === 'removed' ? 'changed' : kind, lines, top, bottom }

    const gap = this.between(start, end)
    if (kind === 'removed') {
      const y = (gap.top + gap.bottom) / 2
      return { kind, lines, top: y, bottom: y }
    }
    // A link's address or a comment shows nowhere; what left no lines on its block does.
    return gap.bottom - gap.top > 40 ? { kind, lines, ...gap } : null
  }

  /** The room between the blocks before and after some lines. */
  private between(start: number, end: number): Span {
    let before: Block | undefined
    let after: Block | undefined
    for (const block of this.blocks) {
      // Footnotes stand at the end of the page, wherever they are written.
      if (block.element.closest('[data-footnotes]')) continue
      if (block.end <= start && (!before || block.end >= before.end)) before = block
      if (block.start >= end && (!after || block.start < after.start)) after = block
    }
    const top = before && boxOf(before.element).bottom
    const bottom = after && boxOf(after.element).top
    return { top: top ?? bottom ?? 0, bottom: Math.max(bottom ?? top ?? 0, top ?? 0) }
  }

  /** The new words of a changed line, where they can be found in the text as shown. */
  words(change: Change, before: string[]): Range[] {
    const count = change.end - change.start
    if (count !== change.oldEnd - change.oldStart || count > 100) return []
    const ranges: Range[] = []
    for (let i = 0; i < count; i++) {
      const line = change.start + i
      const text = this.source.lines[line]
      const part = changedPart(before[change.oldStart + i], text)
      if (!part) continue
      const block = this.blocks.findLast((block) => block.start <= line && block.end > line)
      const pre = this.file ?? (block?.element.tagName === 'PRE' ? block.element : null)
      let range: Range | null = null
      if (pre) {
        const index = line - (this.file ? 0 : this.firstCodeLine(block!))
        if (index >= 0) range = this.codeLines(pre).text(index, part.start, part.end)
      } else if (block) {
        // Written as shown, and only once: with other marks around it, it is left alone.
        const words = text.slice(part.start, part.end)
        const shown = buildTextIndex(block.element)
        const at = shown.content.indexOf(words)
        if (at >= 0 && shown.content.indexOf(words, at + 1) < 0)
          range = rangeAt(shown, at, at + words.length)
      }
      if (range) ranges.push(range)
    }
    return ranges
  }

  /** The line at a height of the window, and how far into it that is. */
  lineAt(y: number): { line: number; into: number } | null {
    let first = 0
    let pre = this.file
    if (!pre) {
      const shown = this.blocks.filter(
        ({ element }) => element.getBoundingClientRect().bottom > y + 1
      )
      const over = shown.filter(({ element }) => element.getBoundingClientRect().top <= y + 1)
      const block = over.at(-1) ?? shown[0]
      if (!block) return null
      if (block.element.tagName !== 'PRE' || block.element.getBoundingClientRect().top > y)
        return { line: block.start, into: y - block.element.getBoundingClientRect().top }
      pre = block.element
      first = this.firstCodeLine(block)
    }
    const code = this.codeLines(pre)
    const line = code.at(y)
    return { line: first + line, into: y - code.top(line) }
  }

  /** Where a line starts; within a block that has no lines of its own, where the block does. */
  topOf(line: number): number | null {
    if (this.file) return this.codeLines(this.file).top(line)
    const block =
      this.blocks.findLast((block) => block.start <= line && block.end > line) ??
      this.blocks.find((block) => block.start >= line)
    if (!block) return null
    if (block.element.tagName !== 'PRE') return block.element.getBoundingClientRect().top
    return this.codeLines(block.element).top(line - this.firstCodeLine(block))
  }
}
