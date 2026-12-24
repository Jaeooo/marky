import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { wordDiff, type AgentEdit } from '../../../shared/edits'
import { Button } from './ui'

/** A change to the document an answer proposes: what goes and what comes, and its button. */
export default function AgentEditCard({
  change,
  edit,
  onChange
}: {
  change: { old: string; new: string }
  /** Unset until the answer is complete. */
  edit?: AgentEdit
  onChange: (apply: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const diff = useMemo(() => wordDiff(change.old, change.new), [change.old, change.new])
  return (
    <div className="overflow-hidden rounded-card border border-line text-ui-body">
      <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2">
        {diff.map((part, i) =>
          part.kind === 'same' ? (
            <span key={i}>{part.text}</span>
          ) : part.kind === 'old' ? (
            <del key={i} className="bg-danger/10 text-danger">
              {part.text}
            </del>
          ) : (
            <ins
              key={i}
              className="bg-emerald-500/15 text-emerald-700 no-underline dark:text-emerald-300"
            >
              {part.text}
            </ins>
          )
        )}
      </div>
      {edit && (
        <div className="flex items-center gap-2 border-t border-line py-1.5 pl-3 pr-1.5">
          <span role="status" className="min-w-0 flex-1 text-ui-caption text-muted">
            {edit.problem
              ? t(`agent.edits.problem.${edit.problem}`)
              : t(`agent.edits.${edit.applied ? 'applied' : change.new ? 'proposed' : 'deleted'}`)}
          </span>
          <Button
            size="sm"
            variant={edit.applied ? 'ghost' : 'primary'}
            onClick={() => onChange(!edit.applied)}
          >
            {t(edit.applied ? 'agent.edits.undo' : 'agent.edits.apply')}
          </Button>
        </div>
      )}
    </div>
  )
}
