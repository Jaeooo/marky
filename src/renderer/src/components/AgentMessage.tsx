import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentErrorCode, AgentStep } from '../../../shared/agent'
import { IconButton } from './ui'
import { CheckIcon, ChevronLeftIcon, CopyIcon } from './ui/Icons'

// The Markdown renderer is large; load it with the first answer.
const AgentAnswer = lazy(() => import('./AgentAnswer'))

export interface Answer {
  role: 'assistant'
  text: string
  /** What the model searched for and read on the way. */
  steps: AgentStep[]
  startedAt: number
  /** Unset while the answer is being written. */
  endedAt?: number
  error?: AgentErrorCode
  /** Who answered, for error messages. */
  providerName: string
}

/** One answer: how long it took (opens to show the steps), the text, then copy and time. */
export default function AgentMessage({ answer }: { answer: Answer }): JSX.Element {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const { text, steps, startedAt, endedAt, error } = answer
  const seconds = endedAt ? Math.max(1, Math.round((endedAt - startedAt) / 1000)) : 0
  const stepText = (step: AgentStep): string =>
    t(`agent.step.${step.kind}${step.detail ? '' : 'All'}`, { detail: step.detail })
  const last = steps[steps.length - 1]
  const status = endedAt
    ? seconds < 60
      ? t('agent.workedSeconds', { seconds })
      : t('agent.workedMinutes', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 })
    : text
      ? t('agent.writing')
      : last
        ? stepText(last)
        : t('agent.thinking')

  return (
    <div className="flex flex-col gap-2 text-sm text-ink">
      {steps.length > 0 ? (
        <details className="group text-muted">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-field outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus">
            <span className="truncate">{status}</span>
            <ChevronLeftIcon className="shrink-0 rotate-180 group-open:-rotate-90" />
          </summary>
          <ul className="mt-2 space-y-1 border-l border-line pl-3 text-ui-caption">
            {steps.map((step, i) => (
              <li key={i} className="break-words">
                {stepText(step)}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="text-muted">{status}</p>
      )}
      {text && (
        <Suspense fallback={<div className="whitespace-pre-wrap">{text}</div>}>
          <AgentAnswer text={text} />
        </Suspense>
      )}
      {error && (
        <p className="text-danger">{t(`agent.error.${error}`, { name: answer.providerName })}</p>
      )}
      {endedAt && text && (
        <div className="-ml-1.5 flex items-center gap-1.5 text-ui-caption text-muted">
          <IconButton
            size="sm"
            label={t(copied ? 'agent.copied' : 'agent.copy')}
            onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </IconButton>
          <time dateTime={new Date(endedAt).toISOString()}>
            {new Date(endedAt).toLocaleTimeString(i18n.language, { timeStyle: 'short' })}
          </time>
        </div>
      )}
    </div>
  )
}
