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

type Props = ComponentPropsWithoutRef<'code'> &
  CodeBlockData & {
    /** Draws the text in place of one run of tokens; `tokens` is null without colors. */
    render?: (tokens: ThemedToken[][] | null) => ReactNode
  }

/** The two themes' own text color, set once on the block: most of the text has no element. */
const PLAIN = { light: '#000000', dark: '#D4D4D4' }

/** The dark theme's `color-scheme` picks between the two. */
const themeColor = (light: string, dark: string): string =>
  `color-mix(in srgb, light-dark(${light}, ${dark}), black var(--code-darken, 0%))`

/** Null for plain text. The themes differ in colors only, not in bold or italic. */
function tokenStyle({ htmlStyle = {} }: ThemedToken): CSSProperties | null {
  const light = htmlStyle['--shiki-light']
  const dark = htmlStyle['--shiki-dark']
  const style = {
    color: themeColor(light, dark),
    fontStyle: htmlStyle['--shiki-light-font-style'],
    fontWeight: htmlStyle['--shiki-light-font-weight'],
    textDecoration: htmlStyle['--shiki-light-text-decoration']
  }
  const plain = light === PLAIN.light && dark === PLAIN.dark
  return plain && !style.fontStyle && !style.fontWeight && !style.textDecoration ? null : style
}

/**
 * Fill gaps from the source so CRLF, tabs and trailing blank lines stay exact.
 * `start` and `stop`: the part of `text` that `lines` are.
 */
export function codeTokenElements(
  text: string,
  lines: ThemedToken[][],
  start = 0,
  stop = text.length
): ReactNode[] {
  const elements: ReactNode[] = []
  let end = start
  for (const token of lines.flat()) {
    const style = token.content ? tokenStyle(token) : null
    if (!style) continue
    if (token.offset > end) elements.push(text.slice(end, token.offset))
    elements.push(
      <span key={token.offset} style={style}>
        {token.content}
      </span>
    )
    end = token.offset + token.content.length
  }
  if (end < stop) elements.push(text.slice(end, stop))
  return elements
}

export default function HighlightedCode({
  text,
  language,
  className,
  children,
  render,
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

  const tokens = (eligible && current?.tokens) || null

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
      className={className}
      style={tokens ? { color: themeColor(PLAIN.light, PLAIN.dark) } : undefined}
      data-render-pending={eligible && !current ? 'true' : undefined}
    >
      {render ? render(tokens) : tokens ? codeTokenElements(text, tokens) : (children ?? text)}
    </code>
  )
}
