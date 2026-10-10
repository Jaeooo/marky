import type { TextLayer } from 'pdfjs-dist'

/** Map PDF.js's original UTF-16 offsets to the unmodified selectable text layer. */
export function pdfSearchRanges(
  layer: Pick<TextLayer, 'textDivs' | 'textContentItemsStr'>,
  starts: number[],
  lengths: number[],
  document: Document
): { index: number; range: Range }[] {
  let offset = 0
  const parts = layer.textContentItemsStr.map((text, index) => {
    const part = {
      node: layer.textDivs[index]?.firstChild,
      start: offset,
      end: offset + text.length
    }
    offset = part.end
    return part
  })
  const ranges: { index: number; range: Range }[] = []
  starts.forEach((start, index) => {
    const end = start + lengths[index]
    if (!Number.isFinite(end) || end <= start || start < 0 || end > offset) return
    const first = parts.find((part) => part.end > start && part.start <= start)
    const last = parts.find((part) => part.end >= end && part.start < end)
    if (first?.node?.nodeType !== 3 || last?.node?.nodeType !== 3) return
    const range = document.createRange()
    range.setStart(first.node, start - first.start)
    range.setEnd(last.node, end - last.start)
    ranges.push({ index, range })
  })
  return ranges
}
