import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import type { ThemedToken } from 'shiki/core'
import { lineNumbers, splitLines } from '../code/lines'
import { codeTokenElements } from './HighlightedCode'
import './CodeLines.css'

interface Props {
  text: string
  tokens: ThemedToken[][] | null
}

/**
 * The text of a code file in blocks of lines, so that only those near the window are laid out.
 * The numbers are generated content: selecting, copying, searching and highlights see only the
 * file's own text.
 */
export default function CodeLines({ text, tokens }: Props): JSX.Element {
  const chunks = useMemo(() => splitLines(text), [text])
  const elements = useMemo(
    () =>
      chunks.map((chunk) => {
        const { line, lines, start, end, columns } = chunk
        return (
          <span
            key={line}
            className="code-chunk"
            data-line={line}
            data-lines={lines}
            data-numbers={lineNumbers(chunk)}
            style={{ '--lines': lines, '--columns': columns } as CSSProperties}
          >
            {tokens
              ? codeTokenElements(text, tokens.slice(line - 1, line - 1 + lines), start, end)
              : text.slice(start, end)}
          </span>
        )
      }),
    [chunks, text, tokens]
  )
  // Colors make the first look at a block slow, so blocks out of view are styled in idle time.
  const linesRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!tokens) return
    const blocks = [...(linesRef.current?.children ?? [])]
    let next = 0
    const step = (deadline: IdleDeadline): void => {
      while (next < blocks.length && deadline.timeRemaining() > 5)
        blocks[next++].firstElementChild?.getBoundingClientRect()
      if (next < blocks.length) idle = requestIdleCallback(step)
    }
    let idle = requestIdleCallback(step)
    return () => cancelIdleCallback(idle)
  }, [tokens])

  const last = chunks[chunks.length - 1]
  const digits = String(last.line + last.lines - 1).length
  return (
    <span ref={linesRef} className="code-lines" style={{ '--digits': digits } as CSSProperties}>
      {elements}
    </span>
  )
}
