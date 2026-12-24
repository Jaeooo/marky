import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AGENT_PROVIDER_NAMES,
  type AgentAnswer as Answer,
  type AgentStep
} from '../../../shared/agent'
import { splitEdits } from '../../../shared/edits'
import AgentEditCard from './AgentEditCard'
import { IconButton } from './ui'
import { CheckIcon, ChevronLeftIcon, CopyIcon } from './ui/Icons'

// The Markdown renderer is large; load it with the first answer.
const AgentAnswer = lazy(() => import('./AgentAnswer'))

/** One answer: how long it took (opens to show the steps), the text, then copy and time. */
export default function AgentMessage({
  answer,
  onPage
}: {
  answer: Answer
  onPage?: (page: number) => void
}): JSX.Element {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const { text, steps, startedAt, endedAt, error } = answer
  const { parts, writing, broken } = splitEdits(text)
  const seconds = endedAt ? Math.max(1, Math.round((endedAt - startedAt) / 1000)) : 0
  const stepText = (step: AgentStep): string =>
    t(`agent.step.${step.kind}${step.detail ? '' : 'All'}`, { detail: step.detail })
  const editIndex = (part: number): number =>
    parts.slice(0, part).filter((other) => typeof other !== 'string').length
  // Without the tags: a change is copied as its new text.
  const plain = parts
    .map((part) => (typeof part === 'string' ? part.trim() : part.new))
    .join('\n\n')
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

  // One line at a time: a change being written has its own, below.
  const shimmer = endedAt || writing ? '' : 'text-shimmer'

  return (
    <div className="flex flex-col gap-2 text-ui-chat text-ink">
      {steps.length > 0 ? (
        <details className="group text-muted">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-field outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus">
            <span className={`truncate ${shimmer}`}>{status}</span>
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
        <p className={`w-fit ${shimmer || 'text-muted'}`}>{status}</p>
      )}
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          <Suspense key={i} fallback={<div className="whitespace-pre-wrap">{part}</div>}>
            <AgentAnswer text={part} folder={answer.folder} onPage={onPage} />
          </Suspense>
        ) : (
          <AgentEditCard
            key={i}
            change={part}
            edit={answer.edits?.[editIndex(i)]}
            onChange={(apply) => {
              if (answer.id) window.marky.agentEdit(answer.id, editIndex(i), apply)
            }}
          />
        )
      )}
      {writing && !endedAt && <p className="text-shimmer w-fit">{t('agent.edits.writing')}</p>}
      {(writing || broken) && endedAt && <p className="text-muted">{t('agent.edits.broken')}</p>}
      {error && (
        <p className="text-danger">
          {t(`agent.error.${error}`, { name: AGENT_PROVIDER_NAMES[answer.provider] })}
        </p>
      )}
      {endedAt && text && (
        <div className="-ml-1.5 flex items-center gap-1.5 text-ui-caption text-muted">
          <IconButton
            size="sm"
            label={t(copied ? 'agent.copied' : 'agent.copy')}
            onClick={() => void navigator.clipboard.writeText(plain).then(() => setCopied(true))}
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
