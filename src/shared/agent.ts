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
