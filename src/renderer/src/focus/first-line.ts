/** Where the reader is in a text: a character of the first line that shows, and how far down it is. */
interface Line {
  node: Node
  offset: number
  down: number
  /** The scroll that has it there. */
  scrollTop: number
}

function lineTop({ node, offset }: Pick<Line, 'node' | 'offset'>): number | undefined {
  if (node instanceof Element)
    return (
      node.childNodes[offset] instanceof Element ? (node.childNodes[offset] as Element) : node
    ).getBoundingClientRect().top
  const length = node.textContent?.length ?? 0
  const start = Math.max(0, Math.min(offset, length - 1))
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, Math.min(start + 1, length))
  return range.getClientRects()[0]?.top
}

function firstLine(scroller: HTMLElement, text: HTMLElement): Line | null {
  const { top, bottom } = scroller.getBoundingClientRect()
  const box = text.getBoundingClientRect()
  const x = box.left + parseFloat(getComputedStyle(text).paddingLeft) + 2
  // Between two paragraphs, or under a bar, there is no text: look further down.
  for (let y = top + 1; y < bottom; y += 6) {
    const caret = document.caretRangeFromPoint(x, y)
    if (!caret || !text.contains(caret.startContainer)) continue
    const line = { node: caret.startContainer, offset: caret.startOffset }
    const at = lineTop(line)
    if (at !== undefined) return { ...line, down: at - top, scrollTop: scroller.scrollTop }
  }
  return null
}

/**
 * Keeps the first line where it is while `change` lays the text out at another width.
 * The line is looked up again only after the reader has scrolled: a line starts with
 * another word at another width, so going back and forth would creep up the text.
 */
export function lineKeeper(): (
  scroller: HTMLElement,
  text: HTMLElement,
  change: () => void
) => void {
  let line: Line | null = null
  return (scroller, text, change) => {
    if (line?.scrollTop !== scroller.scrollTop || !line.node.isConnected)
      line = scroller.scrollTop > 0 ? firstLine(scroller, text) : null
    change()
    const at = line && lineTop(line)
    if (!line || at == null) return
    scroller.scrollTop += at - scroller.getBoundingClientRect().top - line.down
    line.scrollTop = scroller.scrollTop
  }
}
