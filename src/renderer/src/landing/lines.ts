export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export const middle = (box: Box): number => (box.top + box.bottom) / 2

/** Raised or smaller text beside other text still stands in its line. */
export const sameLine = (a: Box, b: Box): boolean =>
  (middle(a) > b.top && middle(a) < b.bottom) || (middle(b) > a.top && middle(b) < a.bottom)

export const join = (a: Box, b: Box): Box => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom)
})

/** The line at a height, or the next one below it, out of a text's boxes in reading order. */
export function lineFrom(boxes: Iterable<Box>, y = -Infinity): Box | null {
  let line: Box | null = null
  for (const box of boxes) {
    if (!line) {
      if (middle(box) >= y) line = box
    } else if (sameLine(line, box)) line = join(line, box)
    else if (box.top > line.bottom) break
  }
  return line
}

/**
 * The piece of a page's text a place on it means: the next one below, in the column at `x`.
 * Within `reach`: further down there is a picture or blank paper at the place, not a line.
 */
export function pieceFrom<T extends Box>(
  pieces: T[],
  { x, y }: { x: number; y: number },
  reach: number
): T | undefined {
  let best: { piece: T; far: number } | undefined
  for (const piece of pieces) {
    const down = middle(piece) - y
    if (down < 0 || down > reach) continue
    const far = down + Math.max(0, piece.left - x, x - piece.right) / 4
    if (!best || far < best.far) best = { piece, far }
  }
  return best?.piece
}

/** The run of text around a piece of a line: a wide gap is the space between two columns. */
export function runAround(piece: Box, line: Box[]): Box {
  const gap = (piece.bottom - piece.top) * 2
  let run = piece
  for (const box of [...line].sort((a, b) => a.left - b.left))
    if (sameLine(run, box) && box.left - run.right < gap && box.right > run.left)
      run = join(run, box)
  for (const box of [...line].sort((a, b) => b.right - a.right))
    if (sameLine(run, box) && run.left - box.right < gap && box.left < run.right)
      run = join(run, box)
  return run
}

const plain = (text: string): string => text.replace(/\s+/g, '').toLowerCase()

/**
 * Which of a page's lines is the heading an outline entry names: it reads like it, with or
 * without its number, or is the first part of a long one. The largest, as the running head
 * and the contents repeat it.
 */
export function titleLine(lines: { text: string; height: number }[], title: string): number {
  const wanted = plain(title)
  let best = -1
  lines.forEach(({ text, height }, at) => {
    const line = plain(text)
    const same =
      wanted.length > 0 &&
      (line.includes(wanted)
        ? line.length <= wanted.length + 12
        : wanted.includes(line) && line.length >= Math.max(3, wanted.length / 2))
    if (same && height > (lines[best]?.height ?? 0)) best = at
  })
  return best
}
