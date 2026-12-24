/** Lines in one block of a code file. Only blocks near the window are laid out. */
export const CHUNK_LINES = 20

export interface CodeChunk {
  /** Of its first line, counted from 1. */
  line: number
  lines: number
  /** Where it is in the text; the last line's end belongs to it. */
  start: number
  end: number
  /** Width of its longest line in digits, close enough to reserve room for it. */
  columns: number
}

export function splitLines(text: string): CodeChunk[] {
  const chunks: CodeChunk[] = []
  let chunk: CodeChunk | undefined
  for (let start = 0, line = 1; start < text.length || line === 1; line++) {
    const newline = text.indexOf('\n', start)
    const end = newline < 0 ? text.length : newline + 1
    if (!chunk || chunk.lines === CHUNK_LINES) {
      chunk = { line, lines: 0, start, end, columns: 0 }
      chunks.push(chunk)
    }
    chunk.lines++
    chunk.end = end
    chunk.columns = Math.max(chunk.columns, end - start)
    start = end
  }
  return chunks
}

/** The number column of `chunk`; with `rows`, each number stands at its line's first row. */
export function lineNumbers(
  { line, lines }: Pick<CodeChunk, 'line' | 'lines'>,
  rows?: number[]
): string {
  let column = ''
  for (let i = 0; i < lines; i++) column += line + i + '\n'.repeat(rows?.[i] ?? 1)
  return column
}

export interface LineTarget {
  line: number
  column?: number
}

/** "120", "120:8", or either at the end of what a compiler prints ("steps.ts:120:8"). */
export function parseLineTarget(input: string): LineTarget | null {
  const match = /(\d+)(?::(\d*))?\s*$/.exec(input)
  if (!match) return null
  return { line: Math.max(1, Number(match[1])), column: Number(match[2]) || undefined }
}

/** The text and language of a code file, which arrives as one fenced block. */
export function unfence(source: string): { text: string; language: string } {
  const start = source.indexOf('\n') + 1
  const fence = /^`*/.exec(source)![0]
  return {
    text: source.slice(start, source.length - fence.length - 1),
    language: source.slice(fence.length, start - 1)
  }
}
