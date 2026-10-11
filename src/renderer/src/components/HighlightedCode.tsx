import {
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode
} from 'react'
import type { ThemedToken } from 'shiki/core'
import { codeLanguage, highlightCode, MAX_HIGHLIGHT_LENGTH } from '../markdown/highlight-code'
import type { CodeBlockData } from '../markdown/code-blocks'
import './HighlightedCode.css'

type Props = ComponentPropsWithoutRef<'code'> & CodeBlockData

/** Fill gaps from the source so CRLF, tabs and trailing blank lines stay exact. */
export function codeTokenElements(text: string, lines: ThemedToken[][]): ReactNode[] {
  const elements: ReactNode[] = []
  let end = 0
  for (const token of lines.flat()) {
    if (!token.content) continue
    if (token.offset > end) elements.push(text.slice(end, token.offset))
    elements.push(
      <span key={token.offset} style={token.htmlStyle as CSSProperties}>
        {token.content}
      </span>
    )
    end = token.offset + token.content.length
  }
  if (end < text.length) elements.push(text.slice(end))
  return elements
}

export default function HighlightedCode({
  text,
  language,
  className,
  children,
  ...props
}: Props): JSX.Element {
  const disabled = className
    ?.split(/\s+/)
    .some((name) => name === 'no-highlight' || name === 'nohighlight')
  const eligible =
    !disabled && Boolean(codeLanguage(language)) && text.length <= MAX_HIGHLIGHT_LENGTH
  const [result, setResult] = useState<{
    text: string
    language?: string
    tokens: ThemedToken[][] | null
  } | null>(null)
  const current = result?.text === text && result.language === language ? result : null

  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    void highlightCode(text, language, controller.signal).then(
      (tokens) => {
        if (!controller.signal.aborted) setResult({ text, language, tokens })
      },
      () => {
        if (!controller.signal.aborted) setResult({ text, language, tokens: null })
      }
    )
    return () => {
      controller.abort()
    }
  }, [text, language, eligible])

  return (
    <code
      {...props}
      className={eligible && current?.tokens ? `${className ?? ''} shiki-code` : className}
      data-render-pending={eligible && !current ? 'true' : undefined}
    >
      {eligible && current?.tokens ? codeTokenElements(text, current.tokens) : (children ?? text)}
    </code>
  )
}
