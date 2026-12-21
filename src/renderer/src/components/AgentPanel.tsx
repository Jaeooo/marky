import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CloseIcon, IconButton } from './ui'

/** Width of the panel beside the document. */
export const AGENT_PANEL_WIDTH = 340

interface Props {
  onClose: () => void
}

/**
 * The right-hand panel for asking a model about the open document. Layout only for now:
 * no model is connected, so sending is off and the panel says so.
 */
export default function AgentPanel({ onClose }: Props): JSX.Element {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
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
        {/* The toolbar button already says Ask; the header names the conversation instead.
            shortcut: always "New chat" until conversations are kept; then their title. */}
        <span className="min-w-0 flex-1 truncate text-ui-body text-ink">
          {t('agent.newSession')}
        </span>
        <IconButton size="sm" label={t('agent.close')} title={t('agent.close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>

      {/* Empty until there are messages: the composer's placeholder is the only prompt. */}
      <div className="min-h-0 flex-1 overflow-y-auto" />

      <form
        className="m-3 mt-0 flex flex-col gap-2 rounded-xl border border-control-line/50 bg-ink/[0.03] p-2 focus-within:border-control-line"
        onSubmit={(e) => e.preventDefault()}
      >
        <textarea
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
