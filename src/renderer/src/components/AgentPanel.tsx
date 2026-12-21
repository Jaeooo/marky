import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CloseIcon, IconButton, SparkleIcon } from './ui'

/** Width of the panel beside the document. */
export const AGENT_PANEL_WIDTH = 340

/** Starter questions shown before the first message. */
const SUGGESTIONS = [
  'agent.suggestSummary',
  'agent.suggestTerms',
  'agent.suggestQuestions'
] as const

interface Props {
  /** The open document's name, shown as what the question is about. */
  documentName: string
  onClose: () => void
}

/**
 * The right-hand panel for asking a model about the open document. Layout only for now:
 * no model is connected, so sending is off and the panel says so.
 */
export default function AgentPanel({ documentName, onClose }: Props): JSX.Element {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // shortcut: no model can be connected yet, so nothing can be sent; replace with the connection state.
  const connected = false

  return (
    <aside
      aria-label={t('agent.title')}
      className={`flex h-full shrink-0 flex-col text-ui-body ${
        window.marky.tabbed ? '' : 'border-l border-line bg-panel/40'
      }`}
      style={{ width: AGENT_PANEL_WIDTH }}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 pl-3 pr-1">
        <SparkleIcon className="shrink-0 text-muted" />
        <span className="sidebar-title flex-1">{t('agent.title')}</span>
        <IconButton size="sm" label={t('agent.close')} title={t('agent.close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>

      <div className="mx-3 flex items-center gap-2 rounded-field border border-line px-3 py-2">
        <span className="h-2 w-2 shrink-0 rounded-full bg-ink/20" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-ui-caption text-muted">
          {t('agent.noModel')}
        </span>
        <button
          type="button"
          disabled
          className="shrink-0 text-ui-caption font-medium text-ink disabled:opacity-50"
          title={t('agent.connectSoon')}
        >
          {t('agent.connect')}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto px-3 py-4">
        <p className="px-1 text-ui-caption text-muted">{t('agent.empty')}</p>
        {SUGGESTIONS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setDraft(t(key))
              inputRef.current?.focus()
            }}
            className="rounded-field border border-line px-3 py-2 text-left text-ui-body text-ink transition-colors hover:bg-ink/[0.05]"
          >
            {t(key)}
          </button>
        ))}
      </div>

      <form
        className="m-3 mt-0 flex flex-col gap-2 rounded-xl border border-control-line/50 bg-ink/[0.03] p-2 focus-within:border-control-line"
        onSubmit={(e) => e.preventDefault()}
      >
        <span
          className="self-start truncate rounded-full bg-ink/[0.06] px-2 py-0.5 text-ui-caption text-muted"
          title={documentName}
        >
          {t('agent.about', { name: documentName })}
        </span>
        <textarea
          ref={inputRef}
          value={draft}
          rows={3}
          placeholder={t('agent.placeholder')}
          aria-label={t('agent.placeholder')}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter starts a new line, as in chat apps.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) e.preventDefault()
          }}
          className="resize-none bg-transparent px-1 text-ui-body text-ink outline-none placeholder:text-muted"
        />
        <div className="flex items-center justify-between">
          <span className="px-1 text-ui-caption text-muted">
            {connected ? '' : t('agent.notConnected')}
          </span>
          <button
            type="submit"
            disabled={!connected || !draft.trim()}
            className="rounded-field bg-ink px-3 py-1 text-ui-caption font-medium text-canvas disabled:opacity-30"
          >
            {t('agent.send')}
          </button>
        </div>
      </form>
    </aside>
  )
}
