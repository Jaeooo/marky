import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type MouseEvent
} from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { setCodeWrap, useCodeWrap } from '../code/code-wrap'
import { lineAt, lineRect, numberWrappedLines } from '../code/line-places'
import type { CodeBlockData } from '../markdown/code-blocks'
import { IconButton } from './ui/Button'
import { CheckIcon, CopyIcon, WrapIcon } from './ui/Icons'
import './CodeBlock.css'

type Status = 'idle' | 'copying' | 'copied' | 'failed'
type Props = ComponentPropsWithoutRef<'pre'> &
  CodeBlockData & {
    /** The block is a whole code file, not a part of a document. */
    file?: boolean
  }

const LANGUAGE_NAMES: Record<string, string> = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  bash: 'Bash',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  cpp: 'C++',
  'c++': 'C++'
}

export default function CodeBlock({
  text,
  language,
  file = false,
  children,
  ...props
}: Props): JSX.Element {
  const { t } = useTranslation()
  const [status, setStatus] = useState<Status>('idle')
  const pending = useRef<{ id: number; resetTimer?: ReturnType<typeof setTimeout> }>({ id: 0 })

  useEffect(() => {
    const request = pending.current
    setStatus('idle')
    return () => {
      request.id++
      clearTimeout(request.resetTimer)
    }
  }, [text])

  const copy = async (): Promise<void> => {
    const request = pending.current
    const currentRequest = ++request.id
    clearTimeout(request.resetTimer)
    setStatus('copying')
    try {
      await navigator.clipboard.writeText(text)
      if (currentRequest !== request.id) return
      setStatus('copied')
    } catch {
      if (currentRequest !== request.id) return
      setStatus('failed')
    }
    request.resetTimer = setTimeout(() => setStatus('idle'), 2000)
  }

  const blockRef = useRef<HTMLDivElement>(null)
  // Plain text is prose and always wraps.
  const canUnwrap = language !== 'text'
  const wrap = useCodeWrap(language) || !canUnwrap
  useLayoutEffect(() => {
    const block = blockRef.current
    const scroller = block?.closest('article')?.parentElement
    if (file && wrap && block && scroller) return numberWrappedLines(block, scroller)
    return undefined
  }, [file, wrap, text])

  /** Heights change above the reader too: the same line stays under the header. */
  const toggleWrap = (event: MouseEvent<HTMLElement>): void => {
    const block = blockRef.current
    const scroller = block?.closest('article')?.parentElement
    if (!block || !scroller) return
    const button = event.currentTarget
    const line = file ? lineAt(block, button.parentElement!.getBoundingClientRect().bottom) : 0
    const place = (): number =>
      line ? lineRect(block, line).top : button.getBoundingClientRect().top
    const before = place()
    flushSync(() => setCodeWrap(!wrap))
    scroller.scrollTop += place() - before
  }

  const label = t(
    status === 'copied' ? 'code.copied' : status === 'failed' ? 'code.failed' : 'code.copy'
  )

  return (
    <div
      ref={blockRef}
      className={file ? 'code-block code-file' : 'code-block'}
      data-language={language}
      data-wrap={wrap || undefined}
    >
      <div className="code-block-toolbar not-prose" data-document-ui="true">
        <span>
          {language && language !== 'text'
            ? (LANGUAGE_NAMES[language] ?? language)
            : t('code.plainText')}
        </span>
        {canUnwrap && (
          <IconButton
            size="sm"
            label={t('code.wrap')}
            title={t('code.wrap')}
            aria-pressed={wrap}
            className="code-block-tool ml-auto"
            onClick={toggleWrap}
          >
            <WrapIcon />
          </IconButton>
        )}
        <IconButton
          size="sm"
          label={label}
          title={label}
          aria-busy={status === 'copying'}
          className={`code-block-tool ${status === 'idle' ? '' : 'code-block-tool--visible'}`}
          onClick={() => void copy()}
        >
          {status === 'copied' ? <CheckIcon /> : <CopyIcon />}
        </IconButton>
        <span className="sr-only" role="status">
          {status === 'copied' || status === 'failed' ? label : ''}
        </span>
      </div>
      <pre {...props}>{children}</pre>
      {file && (
        <div className="code-line-mark" data-document-ui="true" aria-hidden="true">
          <i />
        </div>
      )}
    </div>
  )
}
