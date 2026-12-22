/** The models the Ask panel can use: the user's own Claude Code and Codex installs. */
export const AGENT_PROVIDERS = ['claude-code', 'codex'] as const
export type AgentProvider = (typeof AGENT_PROVIDERS)[number]

export const AGENT_PROVIDER_NAMES: Record<AgentProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex'
}

export type AgentErrorCode = 'not-installed' | 'not-logged-in' | 'no-document' | 'failed'

/** What main streams back for one question, tagged with the question's id. */
export type AgentEvent =
  | { id: string; type: 'delta'; text: string }
  | { id: string; type: 'done' }
  | { id: string; type: 'error'; code: AgentErrorCode; detail?: string }

export function isAgentProvider(value: unknown): value is AgentProvider {
  return AGENT_PROVIDERS.includes(value as AgentProvider)
}

/** localStorage key of the model the Ask panel uses, chosen in the panel or in settings. */
export const AGENT_PROVIDER_KEY = 'muni.agent.provider'

/** What settings shows for one model. */
export interface AgentStatus {
  provider: AgentProvider
  installed: boolean
  signedIn: boolean
  /** The account or plan the CLI reports, when signed in. */
  account?: string
}
