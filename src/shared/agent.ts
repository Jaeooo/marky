import type { AgentEdit } from './edits'

/** What runs the Ask panel's models: the user's own Claude Code and Codex installs. */
export const AGENT_PROVIDERS = ['claude-code', 'codex'] as const
export type AgentProvider = (typeof AGENT_PROVIDERS)[number]

export const AGENT_PROVIDER_NAMES: Record<AgentProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex'
}

export type AgentErrorCode = 'not-installed' | 'not-logged-in' | 'no-document' | 'busy' | 'failed'

/** Something the model did before answering; the detail is what it searched or which lines it read. */
export interface AgentStep {
  /** `file`: another file of the folder; `folder`: how many of its files were copied. */
  kind: 'search' | 'read' | 'file' | 'folder'
  detail?: string
}

/** What a question is about, picked in the document: a passage, a PDF page or a part marked on it. */
export interface AgentSubject {
  text?: string
  page?: number
  /** The last page, when a marked part reaches over several. */
  lastPage?: number
  /** The marked part as a picture, a PNG or JPEG data URL; `text` is what it says. */
  image?: string
  /** A small copy of it, kept with the conversation. */
  thumb?: string
}

export interface AgentQuestion {
  role: 'user'
  text: string
  askedAt: number
  /** Text selected in the document that the question is about. */
  quote?: string
  /** The PDF page the question is about. */
  page?: number
  /** The last page, when the marked part reaches over several. */
  lastPage?: number
  /** The marked part the question is about, as a small picture. */
  thumb?: string
}

/** How much of the model's context window a conversation fills, in tokens. */
export interface AgentContext {
  used: number
  limit: number
}

/** One limit of the user's subscription. */
export interface AgentPlanLimit {
  /** Percent left. */
  left: number
  /** Epoch ms at which it starts over. */
  resetsAt: number
}

export interface AgentPlan {
  fiveHours?: AgentPlanLimit
  week?: AgentPlanLimit
}

export interface AgentAnswer {
  role: 'assistant'
  /** Its question's id. */
  id?: string
  text: string
  /** What the model searched for and read on the way. */
  steps: AgentStep[]
  startedAt: number
  /** Unset while the answer is being written. */
  endedAt?: number
  error?: AgentErrorCode
  /** Who answered, for error messages. */
  provider: AgentProvider
  /** The folder that was searched along with the document. */
  folder?: string
  /** After this answer. Codex doesn't report its models' limits. */
  context?: AgentContext
  /** The changes to the document its text proposes, in order. */
  edits?: AgentEdit[]
}

export type AgentMessage = AgentQuestion | AgentAnswer

/** The open document's conversation, and the id of the question still being answered. */
export interface AgentChat {
  messages: AgentMessage[]
  pending: string | null
}

/** What the panel loads: the conversation, and Claude's limits as last reported since the start. */
export interface AgentPanelState extends AgentChat {
  plan: AgentPlan | null
  /** Whether answers can change this kind of document. */
  editable: boolean
}

/** One of the document's conversations, in the title's menu. */
export interface AgentChatEntry {
  id: number
  /** Its first question. */
  label: string
  /** When it was last added to. */
  at: number
  /** The one the panel shows. */
  checked: boolean
}

export interface AgentRequest {
  id: string
  /** An AgentModel's value. */
  model: string
  question: string
  quote?: string
  page?: number
  lastPage?: number
  image?: string
  thumb?: string
  /** The heading the reader is under. */
  section?: string
  /** Let the model search this folder's documents too (Claude Code only). */
  folder?: string
  /** Save the answer's changes to the document without asking first. */
  allowEdits?: boolean
}

/** Most characters of a selection sent with a question. */
export const AGENT_QUOTE_LIMIT = 8000

/** A PNG or JPEG data URL no longer than `limit`: it ends up in a file and in the page. */
const picture = (value: unknown, limit: number): string | undefined =>
  typeof value === 'string' &&
  value.length <= limit &&
  /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value)
    ? value
    : undefined

/** A question from the renderer, or null when it isn't one. */
export function parseAgentRequest(value: unknown): AgentRequest | null {
  const request = value as Partial<AgentRequest> | null
  if (
    !request ||
    typeof request.id !== 'string' ||
    typeof request.model !== 'string' ||
    typeof request.question !== 'string' ||
    !request.question.trim()
  )
    return null
  const { id, model, question, quote, page, lastPage, image, thumb, section, folder } = request
  const allowEdits = request.allowEdits === true
  return {
    id,
    model,
    question,
    quote: typeof quote === 'string' && quote ? quote.slice(0, AGENT_QUOTE_LIMIT) : undefined,
    page: Number.isInteger(page) && page! > 0 ? page : undefined,
    lastPage: Number.isInteger(lastPage) && lastPage! > (page ?? Infinity) ? lastPage : undefined,
    image: picture(image, 5_000_000),
    thumb: picture(thumb, 300_000),
    section: typeof section === 'string' && section ? section.slice(0, 200) : undefined,
    folder: typeof folder === 'string' && folder ? folder : undefined,
    allowEdits
  }
}

/** What main streams back for one question, tagged with the question's id. */
export type AgentEvent =
  | { id: string; type: 'delta'; text: string }
  | { id: string; type: 'step'; step: AgentStep }
  | { id: string; type: 'context'; context: AgentContext }
  | { id: string; type: 'edits'; edits: AgentEdit[] }
  | { id: string; type: 'plan'; plan: AgentPlan }
  | { id: string; type: 'done' }
  | { id: string; type: 'error'; code: AgentErrorCode; detail?: string }

/** One choice in the model picker. */
export interface AgentModel {
  /** "<provider>:<the CLI's model name>"; an empty name leaves the choice to the CLI. */
  value: string
  provider: AgentProvider
  name: string
}

/** Claude Code's aliases, each for the newest model of its family. */
export const CLAUDE_MODELS: AgentModel[] = ['Opus', 'Sonnet', 'Haiku', 'Fable'].map((name) => ({
  value: `claude-code:${name.toLowerCase()}`,
  provider: 'claude-code',
  name
}))

/**
 * A picker value's parts, or null when it isn't one. The name goes on a command line, so
 * only characters no shell or option parser reads specially are let through.
 */
export function parseAgentModel(value: unknown): { provider: AgentProvider; model: string } | null {
  const match = typeof value === 'string' && /^([a-z-]+):((?:[\w.][\w.-]*)?)$/.exec(value)
  if (!match || !AGENT_PROVIDERS.includes(match[1] as AgentProvider)) return null
  return { provider: match[1] as AgentProvider, model: match[2] }
}

/** localStorage key of the model the Ask panel uses, chosen in the panel or in settings. */
export const AGENT_MODEL_KEY = 'muni.agent.model'

/** localStorage key of whether answers may change documents without asking: 'allow' or not. */
export const AGENT_EDITS_KEY = 'muni.agent.edits'

/** What settings shows for one provider. */
export interface AgentStatus {
  provider: AgentProvider
  installed: boolean
  signedIn: boolean
  /** The account or plan the CLI reports, when signed in. */
  account?: string
}
