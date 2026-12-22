import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AGENT_MODEL_KEY,
  AGENT_PROVIDER_NAMES,
  type AgentErrorCode,
  type AgentModel
} from '../../../shared/agent'
import AgentModelLabel from './AgentModelLabel'
import { Select } from './ui/Controls'

/** Width of the panel beside the document. */
export const AGENT_PANEL_WIDTH = 340

interface Message {
  role: 'user' | 'assistant'
  text: string
  error?: AgentErrorCode
}

/**
 * The right-hand panel for asking a model about the open document. The model is the user's
 * own Claude Code or Codex, run by main with their existing sign-in.
 */
export default function AgentPanel(): JSX.Element {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const [models, setModels] = useState<AgentModel[]>([])
  const [model, setModel] = useState<AgentModel | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  // The question being answered, so its stream can be stopped and its events matched.
  const [pending, setPending] = useState<string | null>(null)
  // One conversation per panel; main keeps its history.
  const [conversationId] = useState(() => crypto.randomUUID())
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.marky.agentModels().then((found) => {
      setModels(found)
      const saved = localStorage.getItem(AGENT_MODEL_KEY)
      setModel(found.find((m) => m.value === saved) ?? found[0] ?? null)
    })
  }, [])

  useEffect(
    () =>
      window.marky.onAgentEvent((event) => {
        if (event.id !== pending) return
        if (event.type === 'delta')
          setMessages((all) => {
            const last = all[all.length - 1]
            return [...all.slice(0, -1), { ...last, text: last.text + event.text }]
          })
        else {
          if (event.type === 'error')
            setMessages((all) => [
              ...all.slice(0, -1),
              { ...all[all.length - 1], error: event.code }
            ])
          setPending(null)
        }
      }),
    [pending]
  )

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages])

  const send = (): void => {
    const question = draft.trim()
    if (!question || !model || pending) return
    const id = crypto.randomUUID()
    setPending(id)
    setMessages((all) => [
      ...all,
      { role: 'user', text: question },
      { role: 'assistant', text: '' }
    ])
    setDraft('')
    window.marky.agentAsk(id, model.value, conversationId, question)
  }

  const providerName = model ? AGENT_PROVIDER_NAMES[model.provider] : ''

  return (
    <aside
      aria-label={t('agent.title')}
      className={`flex h-full shrink-0 flex-col text-ui-body ${
        window.marky.tabbed ? '' : 'border-l border-line bg-panel/40'
      }`}
      style={{ width: AGENT_PANEL_WIDTH }}
    >
      {/* The conversation's title. On Windows it sits in the tab bar's top row instead,
          beside the window controls. No close button: the toolbar's Ask button and Ctrl+E
          close the panel.
          shortcut: always "New chat" until conversations are kept; then their title. */}
      {!window.marky.tabbed && (
        <div className="flex h-10 shrink-0 items-center px-3">
          <span className="min-w-0 flex-1 truncate text-ui-body text-ink">
            {t('agent.newSession')}
          </span>
        </div>
      )}

      {/* Empty until there are messages: the composer's placeholder is the only prompt. */}
      <div
        ref={list}
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3"
      >
        {messages.map((message, i) =>
          message.role === 'user' ? (
            <p
              key={i}
              className="max-w-[85%] self-end whitespace-pre-wrap rounded-xl bg-ink/[0.06] px-3 py-2 text-ink"
            >
              {message.text}
            </p>
          ) : (
            // shortcut: answers show as plain text; render their Markdown once users ask for it.
            <div key={i} className="whitespace-pre-wrap text-ink">
              {message.text ||
                (message.error ? null : <span className="text-muted">{t('agent.thinking')}</span>)}
              {message.error && (
                <p className="text-ui-caption text-danger">
                  {t(`agent.error.${message.error}`, { name: providerName })}
                </p>
              )}
            </div>
          )
        )}
      </div>

      <form
        className="m-3 mt-0 flex flex-col gap-2 rounded-xl border border-control-line/50 bg-ink/[0.03] p-2 focus-within:border-control-line"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <textarea
          value={draft}
          rows={3}
          placeholder={t('agent.placeholder')}
          aria-label={t('agent.placeholder')}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter starts a new line, as in chat apps.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
          className="resize-none bg-transparent px-1 text-ui-body text-ink outline-none placeholder:text-muted"
        />
        {/* The model list is wider than its button: it grows into the panel, not past its left edge. */}
        <div className="flex items-center justify-between gap-2 [&_.ui-select-list]:left-0 [&_.ui-select-list]:right-auto">
          {model ? (
            <Select
              className="min-w-0"
              aria-label={t('agent.model')}
              value={model.value}
              disabled={pending !== null}
              onChange={(e) => {
                setModel(models.find((m) => m.value === e.target.value) ?? model)
                localStorage.setItem(AGENT_MODEL_KEY, e.target.value)
              }}
            >
              {models.map((m) => (
                <option key={m.value} value={m.value}>
                  <AgentModelLabel model={m} />
                </option>
              ))}
            </Select>
          ) : (
            <span className="px-1 text-ui-caption text-muted">{t('agent.notConnected')}</span>
          )}
          {pending ? (
            <button
              type="button"
              onClick={() => window.marky.agentStop(pending)}
              className="shrink-0 rounded-field border border-control-line px-3 py-1 text-ui-caption font-medium text-ink"
            >
              {t('agent.stop')}
            </button>
          ) : (
            <button
              type="submit"
              disabled={!model || !draft.trim()}
              className="shrink-0 rounded-field bg-ink px-3 py-1 text-ui-caption font-medium text-canvas disabled:opacity-30"
            >
              {t('agent.send')}
            </button>
          )}
        </div>
      </form>
    </aside>
  )
}
