import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodeBlockData } from '../markdown/code-blocks'
import { IconButton } from './ui/Button'
import { CheckIcon, CopyIcon } from './ui/Icons'
import './CodeBlock.css'

type Status = 'idle' | 'copying' | 'copied' | 'failed'
type Props = ComponentPropsWithoutRef<'pre'> & CodeBlockData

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

export default function CodeBlock({ text, language, children, ...props }: Props): JSX.Element {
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

  const label = t(
    status === 'copied' ? 'code.copied' : status === 'failed' ? 'code.failed' : 'code.copy'
  )

  return (
    <div className="code-block" data-language={language}>
      <div className="code-block-toolbar not-prose" data-document-ui="true">
        <span>
          {language && language !== 'text'
            ? (LANGUAGE_NAMES[language] ?? language)
            : t('code.plainText')}
        </span>
        <IconButton
          size="sm"
          label={label}
          title={label}
          aria-busy={status === 'copying'}
          className={`code-block-copy ${status === 'idle' ? '' : 'code-block-copy--visible'}`}
          onClick={() => void copy()}
        >
          {status === 'copied' ? <CheckIcon /> : <CopyIcon />}
        </IconButton>
        <span className="sr-only" role="status">
          {status === 'copied' || status === 'failed' ? label : ''}
        </span>
      </div>
      <pre {...props}>{children}</pre>
    </div>
  )
}
