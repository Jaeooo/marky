import { useTranslation } from 'react-i18next'
import type { AgentContext, AgentPlan, AgentPlanLimit } from '../../../shared/agent'
import { tooltipProps } from './ui'

const RADIUS = 6
const LENGTH = 2 * Math.PI * RADIUS

/** The share of the conversation's tokens still free; the subscription's limits on hover. */
export default function AgentTokens({
  context: { used, limit },
  plan
}: {
  context: AgentContext
  plan: AgentPlan | null
}): JSX.Element {
  const { t, i18n } = useTranslation()
  const free = Math.max(0, limit - used)
  const percent = Math.round((100 * free) / limit)
  const count = new Intl.NumberFormat(i18n.language, { notation: 'compact' })
  // A limit that has started over since is no longer known.
  const known = (window?: AgentPlanLimit): number | undefined =>
    window && window.resetsAt > Date.now() ? window.left : undefined
  const fiveHours = known(plan?.fiveHours)
  const week = known(plan?.week)
  const text = [
    t('agent.tokens.chat', { percent, free: count.format(free), limit: count.format(limit) }),
    fiveHours !== undefined && t('agent.tokens.fiveHours', { percent: fiveHours }),
    week !== undefined && t('agent.tokens.week', { percent: week })
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <span
      role="img"
      aria-label={text}
      {...tooltipProps(text)}
      className="flex shrink-0 items-center gap-1.5 px-1.5 text-ui-caption tabular-nums text-muted"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        strokeWidth="2"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r={RADIUS} stroke="currentColor" opacity="0.25" />
        <circle
          cx="8"
          cy="8"
          r={RADIUS}
          stroke="currentColor"
          strokeDasharray={`${(LENGTH * free) / limit} ${LENGTH}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
      {percent}%
    </span>
  )
}
