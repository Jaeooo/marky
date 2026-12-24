export interface Source {
  lines: string[]
  /** A code or text file, which arrives as one fenced block: `lines` are the file's own. */
  file: boolean
}

export function readSource(content: string): Source {
  const fence = /^`{3,}/.exec(content)?.[0]
  const lines = content.split('\n')
  const file =
    fence !== undefined && lines.length > 2 && lines.indexOf(fence, 1) === lines.length - 2
  return { lines: file ? lines.slice(1, -2) : lines, file }
}
