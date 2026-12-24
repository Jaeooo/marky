import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AGENT_EDITS_KEY,
  AGENT_MODEL_KEY,
  type AgentAnswer,
  type AgentChatEntry,
  type AgentMessage as Message,
  type AgentModel,
  type AgentPlan,
  type AgentSubject
} from '../../../shared/agent'
import { chatAge } from '../chat-age'
import AgentMessage from './AgentMessage'
import AgentModelLabel from './AgentModelLabel'
import AgentTokens from './AgentTokens'
import ChatTitle from './ChatTitle'
import { IconButton, Menu, tooltipProps } from './ui'
import { Select } from './ui/Controls'
import {
  AllowIcon,
  CloseIcon,
  FolderIcon,
  PencilIcon,
  RegionIcon,
  SendIcon,
  StopIcon
} from './ui/Icons'

/** "Today 2:56 AM"; the date instead of "today" for an older conversation. */
function when(time: number, language: string): string {
  const date = new Date(time)
  const day =
    date.toDateString() === new Date().toDateString()
      ? new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(0, 'day')
      : date.toLocaleDateString(language, { month: 'long', day: 'numeric' })
  const clock = date.toLocaleTimeString(language, { timeStyle: 'short' })
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${clock}`
}

function Quote({ text }: { text: string }): JSX.Element {
  return (
    <blockquote className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap break-words border-l-2 border-control-line pl-2 text-ui-caption text-muted">
      {text}
    </blockquote>
  )
}

const isMac = navigator.platform.startsWith('Mac')

const ROUND_BUTTON =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-canvas outline-none transition-opacity enabled:hover:opacity-85 focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-30'

/** What a question is about: a marked part of a page, a passage, or a whole page. */
function Subject({ text, page, lastPage, thumb }: AgentSubject): JSX.Element | null {
  const { t } = useTranslation()
  const pages = lastPage ? `${page}–${lastPage}` : page
  if (thumb)
    return (
      <figure className="min-w-0 flex-1">
        <img
          src={thumb}
          alt={t('agent.regionOf', { page: pages })}
          className="max-h-32 max-w-full rounded-field border border-control-line/50"
        />
      </figure>
    )
  const quote = text ?? (page && t('agent.page', { page }))
  return quote ? <Quote text={quote} /> : null
}

interface Props {
  /** What was picked in the document to ask about; a new object each time. */
  subject: AgentSubject | null
  onSubjectDone: () => void
  /** The heading the reader is under, read when a question is sent. */
  section: () => string
  /** The sidebar's folder, which a question can cover too. */
  folder: string | null
  /** Jumps to a PDF page an answer cites. */
  onPage?: (page: number) => void
  /** Starts marking a part of a PDF page to ask about. */
  onPickRegion?: () => void
}

/**
 * The right-hand panel for asking a model about the open document. The model is the user's
 * own Claude Code or Codex, run by main with their existing sign-in. Main keeps one
 * conversation per document; App mounts a new panel for each document.
 */
function AgentPanel({
  subject,
  onSubjectDone,
  section,
  folder,
  onPage,
  onPickRegion
}: Props): JSX.Element {
  const { t, i18n } = useTranslation()
  const [draft, setDraft] = useState('')
  const [models, setModels] = useState<AgentModel[]>([])
  const [model, setModel] = useState<AgentModel | null>(null)
  // Null until main has sent the saved conversation.
  const [messages, setMessages] = useState<Message[] | null>(null)
  // The question being answered. The ref is what events are matched against: they can
  // arrive before the state renders.
  const [pending, setPending] = useState<string | null>(null)
  const pendingRef = useRef<string | null>(null)
  const setPendingId = (id: string | null): void => {
    pendingRef.current = id
    setPending(id)
  }
  const [plan, setPlan] = useState<AgentPlan | null>(null)
  // Whether answers can change this document, and whether they may without asking.
  const [editable, setEditable] = useState(false)
  const [allowEdits, setAllowEdits] = useState(
    () => localStorage.getItem(AGENT_EDITS_KEY) === 'allow'
  )
  const [editsMenu, setEditsMenu] = useState(false)
  const editsMenuClosedAt = useRef(0)
  // Off for every new panel: the model reads other files only when asked to.
  const [searchFolder, setSearchFolder] = useState(false)
  // Codex can't read files on Windows, so it can't search a folder.
  const canSearchFolder = folder !== null && model?.provider === 'claude-code'
  const scope = canSearchFolder && searchFolder ? folder : undefined
  const folderName = folder?.split(/[\\/]/).filter(Boolean).pop() ?? ''
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  // Follow the answer as it grows, unless the user has scrolled up to read.
  const follow = useRef(true)

  useEffect(() => {
    void window.marky.agentModels().then((found) => {
      setModels(found)
      const saved = localStorage.getItem(AGENT_MODEL_KEY)
      setModel(found.find((m) => m.value === saved) ?? found[0] ?? null)
    })
  }, [])

  useEffect(() => {
    let current = true
    const offEvents = window.marky.onAgentEvent((event) => {
      // The subscription's limits are the same for every conversation.
      if (event.type === 'plan') return setPlan(event.plan)
      // Changes are also made and taken back long after the answer.
      if (event.type === 'edits')
        return setMessages(
          (all) =>
            all?.map((message) =>
              message.role === 'assistant' && message.id === event.id
                ? { ...message, edits: event.edits }
                : message
            ) ?? null
        )
      if (event.id !== pendingRef.current) return
      const update = (change: (answer: AgentAnswer) => Partial<AgentAnswer>): void =>
        setMessages((all) => {
          if (!all?.length) return all
          const last = all[all.length - 1] as AgentAnswer
          return [...all.slice(0, -1), { ...last, ...change(last) }]
        })
      if (event.type === 'delta') update((last) => ({ text: last.text + event.text }))
      else if (event.type === 'context') update(() => ({ context: event.context }))
      else if (event.type === 'step') update((last) => ({ steps: [...last.steps, event.step] }))
      else {
        const endedAt = Date.now()
        update(() => (event.type === 'error' ? { endedAt, error: event.code } : { endedAt }))
        setPendingId(null)
      }
    })
    const load = (): void =>
      void window.marky.agentChat().then((chat) => {
        if (!current) return
        follow.current = true
        setPendingId(chat.pending)
        setMessages(chat.messages)
        setPlan(chat.plan)
        setEditable(chat.editable)
      })
    // Another conversation was chosen, or settings deleted them.
    const offChanged = window.marky.onAgentChatChanged((focus) => {
      load()
      if (focus) input.current?.focus({ preventScroll: true })
    })
    load()
    return () => {
      current = false
      offEvents()
      offChanged()
    }
  }, [])

  // The menu of this document's conversations, opened from the title.
  const [chats, setChats] = useState<AgentChatEntry[] | null>(null)
  const menuClosedAt = useRef(0)
  const closeMenu = (): void => {
    menuClosedAt.current = performance.now()
    setChats(null)
  }
  useEffect(
    () =>
      window.marky.onToggleChatMenu(() => {
        // Pressing the title while the menu is open closes it first (it loses the focus):
        // the click that follows must not open it again.
        if (performance.now() - menuClosedAt.current < 400) return
        void window.marky.agentChats().then(setChats)
      }),
    []
  )

  // Before paint, so a saved conversation opens at its end.
  useLayoutEffect(() => {
    if (follow.current) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages])

  // The conversation is named after its first question.
  const first = messages?.[0]
  const title = first?.role === 'user' ? first.text : ''
  const loaded = messages !== null
  useEffect(() => {
    if (loaded) window.marky.reportChatTitle(title)
  }, [title, loaded])

  useEffect(() => {
    if (!subject) return
    // After the panel has become visible. No scrolling: the panel may still be sliding in.
    const timer = setTimeout(() => input.current?.focus({ preventScroll: true }), 60)
    return () => clearTimeout(timer)
  }, [subject])

  const send = (text: string): void => {
    const question = text.trim()
    if (!question || !model || !messages || pending) return
    const id = crypto.randomUUID()
    const now = Date.now()
    follow.current = true
    setPendingId(id)
    setMessages([
      ...messages,
      {
        role: 'user',
        text: question,
        quote: subject?.text,
        page: subject?.page,
        lastPage: subject?.lastPage,
        thumb: subject?.thumb,
        askedAt: now
      },
      {
        role: 'assistant',
        id,
        text: '',
        steps: [],
        startedAt: now,
        provider: model.provider,
        folder: scope
      }
    ])
    window.marky.agentAsk({
      id,
      model: model.value,
      question,
      quote: subject?.text,
      page: subject?.page,
      lastPage: subject?.lastPage,
      image: subject?.image,
      thumb: subject?.thumb,
      section: section(),
      folder: scope,
      allowEdits
    })
    onSubjectDone()
  }
  // As of the last answer that says; it stays while the next one is written.
  const context = messages?.findLast(
    (message): message is AgentAnswer => message.role === 'assistant' && Boolean(message.context)
  )?.context
  const placeholder = scope
    ? t('agent.folderPlaceholder', { folder: folderName })
    : t('agent.placeholder')
  const sendDraft = (): void => {
    if (!draft.trim() || !model || !messages || pending) return
    send(draft)
    setDraft('')
  }

  return (
    <aside
      aria-label={t('agent.title')}
      className={`relative flex h-full flex-col text-ui-body ${
        window.marky.tabbed ? '' : 'border-l border-line bg-panel/40'
      }`}
    >
      {/* The conversation's title. On Windows it sits in the tab bar's top row instead,
          beside the window controls. No close button: the toolbar's Ask button and Ctrl+E
          close the panel. */}
      {!window.marky.tabbed && (
        <div className="flex h-10 shrink-0 items-center px-2">
          <ChatTitle title={title} />
        </div>
      )}

      {chats && (
        <Menu
          label={t('agent.chats')}
          items={chats.map((chat) => ({ ...chat, group: t(`agent.age.${chatAge(chat.at)}`) }))}
          empty={t('agent.noChats')}
          // Right under the title, which starts 4px from the panel's edge.
          className={`left-1 w-80 ${window.marky.tabbed ? 'top-0' : 'top-10'}`}
          onSelect={(chat) => {
            closeMenu()
            window.marky.openChat(Number(chat.id))
          }}
          onClose={(escaped) => {
            closeMenu()
            if (escaped) input.current?.focus({ preventScroll: true })
          }}
        />
      )}

      {/* Empty until there are messages: the composer's placeholder is the only prompt. */}
      <div
        ref={list}
        aria-live="polite"
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget
          follow.current = scrollHeight - scrollTop - clientHeight < 40
        }}
        className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-4 pt-2"
      >
        {first?.role === 'user' && (
          <p className="text-center text-ui-caption text-muted">
            {when(first.askedAt, i18n.language)}
          </p>
        )}
        {messages?.map((message, i) =>
          message.role === 'user' ? (
            <div
              key={i}
              className="flex max-w-[85%] flex-col gap-2 self-end rounded-[1.25rem] bg-ink/[0.08] px-4 py-2 text-ui-chat text-ink"
            >
              <Subject {...message} text={message.quote} />
              <p className="whitespace-pre-wrap break-words">{message.text}</p>
            </div>
          ) : (
            <AgentMessage key={i} answer={message} onPage={onPage} />
          )
        )}
      </div>

      <form
        className="m-3 mt-0 flex flex-col gap-2 rounded-xl border border-control-line/50 bg-ink/[0.03] p-2 focus-within:border-control-line"
        onSubmit={(e) => {
          e.preventDefault()
          sendDraft()
        }}
      >
        {subject && (
          <div className="flex flex-col gap-2 px-1 pt-1">
            <div className="flex items-start gap-1 [&_img]:max-h-20">
              <Subject {...subject} />
              <IconButton size="sm" label={t('agent.removeQuote')} onClick={onSubjectDone}>
                <CloseIcon />
              </IconButton>
            </div>
            {!subject.thumb && (
              <div className="flex gap-1.5">
                {(['explain', 'translate', 'summarize'] as const).map((action) => (
                  <button
                    key={action}
                    type="button"
                    disabled={!model || !messages || pending !== null}
                    onClick={() => send(t(`agent.quick.${action}Prompt`))}
                    className="rounded-full border border-control-line/60 px-2.5 py-0.5 text-ui-caption text-ink hover:bg-ink/[0.06] disabled:opacity-40"
                  >
                    {t(`agent.quick.${action}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <textarea
          ref={input}
          value={draft}
          rows={3}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter starts a new line, as in chat apps.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              sendDraft()
            }
          }}
          className="resize-none bg-transparent px-1 text-ui-chat text-ink outline-none placeholder:text-muted"
        />
        {/* The model list is wider than its button: it grows into the panel, not past its left edge. */}
        <div className="flex items-center gap-1 [&_.ui-select-list]:left-0 [&_.ui-select-list]:right-auto">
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
          {canSearchFolder && (
            <IconButton
              label={t('agent.searchFolder', { folder: folderName })}
              aria-pressed={searchFolder}
              className={searchFolder ? 'bg-ink/[0.1] text-ink' : ''}
              disabled={pending !== null}
              onClick={() => setSearchFolder(!searchFolder)}
            >
              <FolderIcon />
            </IconButton>
          )}
          {editable && (
            <div className="relative">
              <IconButton
                label={t(allowEdits ? 'agent.edits.allowHint' : 'agent.edits.askHint')}
                aria-haspopup="menu"
                aria-expanded={editsMenu}
                onClick={() => {
                  // The press that lands here has just closed the open menu.
                  if (performance.now() - editsMenuClosedAt.current > 400) setEditsMenu(true)
                }}
              >
                {allowEdits ? <AllowIcon /> : <PencilIcon />}
              </IconButton>
              {editsMenu && (
                <Menu
                  label={t('agent.edits.title')}
                  items={[
                    { id: 'ask', label: t('agent.edits.ask'), checked: !allowEdits },
                    { id: 'allow', label: t('agent.edits.allow'), checked: allowEdits }
                  ]}
                  empty=""
                  className="bottom-full left-0 mb-1"
                  onSelect={(item) => {
                    setEditsMenu(false)
                    setAllowEdits(item.id === 'allow')
                    localStorage.setItem(AGENT_EDITS_KEY, String(item.id))
                    input.current?.focus({ preventScroll: true })
                  }}
                  onClose={(escaped) => {
                    editsMenuClosedAt.current = performance.now()
                    setEditsMenu(false)
                    if (escaped) input.current?.focus({ preventScroll: true })
                  }}
                />
              )}
            </div>
          )}
          {onPickRegion && (
            <IconButton
              label={t('agent.pickRegion')}
              title={t('agent.pickRegionHint', { key: isMac ? '⌥' : 'Alt' })}
              onClick={onPickRegion}
            >
              <RegionIcon />
            </IconButton>
          )}
          <span className="flex-1" />
          {context && model?.provider === 'claude-code' && (
            <AgentTokens context={context} plan={plan} />
          )}
          {pending ? (
            <button
              type="button"
              onClick={() => window.marky.agentStop(pending)}
              aria-label={t('agent.stop')}
              {...tooltipProps(t('agent.stop'))}
              className={ROUND_BUTTON}
            >
              <StopIcon />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!model || !messages || !draft.trim()}
              aria-label={t('agent.send')}
              {...tooltipProps(t('agent.send'))}
              className={ROUND_BUTTON}
            >
              <SendIcon />
            </button>
          )}
        </div>
      </form>
    </aside>
  )
}

// Resizing re-renders App on every pointer move; a long conversation need not follow.
export default memo(AgentPanel)
