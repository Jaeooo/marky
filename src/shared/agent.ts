/** What runs the Ask panel's models: the user's own Claude Code and Codex installs. */
export const AGENT_PROVIDERS = ['claude-code', 'codex'] as const
export type AgentProvider = (typeof AGENT_PROVIDERS)[number]

export const AGENT_PROVIDER_NAMES: Record<AgentProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex'
}

export type AgentErrorCode = 'not-installed' | 'not-logged-in' | 'no-document' | 'failed'

/** Something the model did before answering; the detail is what it searched or which lines it read. */
export interface AgentStep {
  kind: 'search' | 'read'
  detail?: string
}

/** What main streams back for one question, tagged with the question's id. */
export type AgentEvent =
  | { id: string; type: 'delta'; text: string }
  | { id: string; type: 'step'; step: AgentStep }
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

/** What settings shows for one provider. */
export interface AgentStatus {
  provider: AgentProvider
  installed: boolean
  signedIn: boolean
  /** The account or plan the CLI reports, when signed in. */
  account?: string
}
