/** Height of a mark, in pixels. */
const MARK = 2
/** Marks that run together to more than this leave the bar's thumb free. */
const LONG = 8

/** Up to this many matches are all looked at, however slow. */
const FEW = 500

/**
 * The pixel rows with a match, top to bottom. If `rowOf` is slow (it reads the layout), the
 * matches between two in the same or neighbouring rows are not looked at: they come in reading
 * order. That is at most about two reads for each pixel, whatever the number of matches.
 */
export function markedRows(
  count: number,
  rowOf: (index: number) => number,
  slow = false
): number[] {
  const rows = new Set<number>()
  const between = (low: number, lowRow: number, high: number, highRow: number): void => {
    if (high - low < 2 || Math.abs(highRow - lowRow) < 2) return
    const middle = (low + high) >> 1
    const row = rowOf(middle)
    rows.add(row)
    between(low, lowRow, middle, row)
    between(middle, row, high, highRow)
  }
  if (!slow || count <= FEW) for (let i = 0; i < count; i++) rows.add(rowOf(i))
  else {
    const first = rowOf(0)
    const last = rowOf(count - 1)
    rows.add(first).add(last)
    between(0, first, count - 1, last)
  }
  return [...rows].sort((a, b) => a - b)
}

/** One path for all marks. Those that touch are one box, or a line on each side of the thumb. */
export function marksPath(rows: number[], width: number): string {
  const box = (x: number, top: number, width: number, height: number): string =>
    `M${x} ${top}h${width}v${height}h-${width}z`
  const side = Math.floor(width * 0.3)
  let path = ''
  for (let i = 0; i < rows.length;) {
    const top = rows[i]
    let end = top + MARK
    while (++i < rows.length && rows[i] <= end) end = rows[i] + MARK
    path +=
      end - top > LONG
        ? box(0, top, side, end - top) + box(width - side, top, side, end - top)
        : box(0, top, width, end - top)
  }
  return path
}
