/** The text of an element as one string, with where each text node starts in it. */
export interface TextIndex {
  nodes: Text[]
  starts: number[]
  content: string
}

/** `lineBreaks`: a <br> reads as a line end, as between the lines of a PDF page's text. */
export function buildTextIndex(root: Element, lineBreaks = false): TextIndex {
  const nodes: Text[] = []
  const starts: number[] = []
  let content = ''
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | (lineBreaks ? NodeFilter.SHOW_ELEMENT : 0),
    {
      acceptNode: (node) => {
        if (node.nodeType !== Node.TEXT_NODE)
          return node.nodeName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
        // Buttons (copy, expand) are chrome, not document text.
        return node.parentElement?.closest('button, script, style')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT
      }
    }
  )
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      content += '\n'
      continue
    }
    nodes.push(node as Text)
    starts.push(content.length)
    content += (node as Text).data
  }
  return { nodes, starts, content }
}

/** A DOM range over [start, end) of the indexed text. */
export function rangeAt(index: TextIndex, start: number, end: number): Range | null {
  const end_ = (i: number): number => index.starts[i] + index.nodes[i].data.length
  // A start on a node boundary belongs to the next node, an end to the previous one.
  const from = index.nodes.findIndex((_, i) => start < end_(i))
  const to = index.nodes.findIndex((_, i) => end <= end_(i) && end > index.starts[i])
  if (from < 0 || to < 0 || end <= start) return null
  const range = document.createRange()
  range.setStart(index.nodes[from], Math.max(0, start - index.starts[from]))
  range.setEnd(index.nodes[to], end - index.starts[to])
  return range
}

/** Offset of a DOM position in the index, or -1 when it is outside the indexed text. */
export function offsetIn(index: TextIndex, container: Node, offset: number): number {
  if (container.nodeType === Node.TEXT_NODE) {
    const i = index.nodes.indexOf(container as Text)
    return i < 0 ? -1 : index.starts[i] + offset
  }
  const child = container.childNodes[offset]
  if (child) {
    // The start of the first text node that is the child, inside it, or after it.
    const i = index.nodes.findIndex(
      (node) =>
        node === child ||
        child.contains(node) ||
        Boolean(child.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
    return i < 0 ? index.content.length : index.starts[i]
  }
  // After the last child: the end of the text inside the container.
  for (let i = index.nodes.length - 1; i >= 0; i--) {
    if (container.contains(index.nodes[i])) return index.starts[i] + index.nodes[i].data.length
  }
  return -1
}
