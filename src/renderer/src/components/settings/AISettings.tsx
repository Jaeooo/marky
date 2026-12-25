import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AGENT_MODEL_KEY,
  AGENT_PROVIDER_NAMES,
  type AgentModel,
  type AgentProvider,
  type AgentStatus
} from '../../../../shared/agent'
import AgentModelLabel from '../AgentModelLabel'
import { Button, Select, SettingsRow, SettingsSection } from '../ui'

const LOGIN_COMMANDS: Record<AgentProvider, string> = {
  'claude-code': 'claude auth login',
  codex: 'codex login'
}

/** The models the Ask panel can use: their sign-in, the default, and the data they leave. */
export default function AISettings(): JSX.Element {
  const { t } = useTranslation()
  const [statuses, setStatuses] = useState<AgentStatus[] | null>(null)
  const [models, setModels] = useState<AgentModel[]>([])
  const [preferred, setPreferred] = useState(() => localStorage.getItem(AGENT_MODEL_KEY))
  const [cleared, setCleared] = useState<'busy' | 'done' | null>(null)

  // Checked on opening and whenever the window comes back, e.g. after signing in in a terminal.
  useEffect(() => {
    const check = (): void => {
      void window.marky.agentStatus().then(setStatuses)
      void window.marky.agentModels().then(setModels)
    }
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])

  const ready = models.filter((m) =>
    statuses?.some((s) => s.provider === m.provider && s.installed && s.signedIn)
  )
  const current = ready.find((m) => m.value === preferred) ?? ready[0]

  return (
    <>
      <SettingsSection title={t('settings.ai.connections')}>
        <div className="space-y-6">
          {(statuses ?? []).map((status) => {
            const name = AGENT_PROVIDER_NAMES[status.provider]
            return (
              <SettingsRow
                key={status.provider}
                label={name}
                controlId={`ai-${status.provider}`}
                description={
                  !status.installed
                    ? t('settings.ai.installHint', { name })
                    : status.signedIn
                      ? status.account
                      : t('settings.ai.loginHint', { command: LOGIN_COMMANDS[status.provider] })
                }
              >
                <span
                  id={`ai-${status.provider}`}
                  className={`shrink-0 text-ui-caption ${status.installed && status.signedIn ? 'text-ink' : 'text-muted'}`}
                >
                  {t(
                    !status.installed
                      ? 'settings.ai.notInstalled'
                      : status.signedIn
                        ? 'settings.ai.connected'
                        : 'settings.ai.signedOut'
                  )}
                </span>
              </SettingsRow>
            )
          })}
          {statuses === null && (
            <p className="text-ui-caption text-muted">{t('settings.ai.checking')}</p>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title={t('settings.ai.usage')} divided>
        <div className="space-y-6">
          <SettingsRow
            label={t('settings.ai.default')}
            description={t('settings.ai.defaultHint')}
            controlId="ai-default"
          >
            <Select
              id="ai-default"
              className="w-44"
              value={current?.value ?? ''}
              disabled={ready.length === 0}
              onChange={(event) => {
                localStorage.setItem(AGENT_MODEL_KEY, event.target.value)
                setPreferred(event.target.value)
              }}
            >
              {ready.length === 0 && <option value="">{t('settings.ai.none')}</option>}
              {ready.map((m) => (
                <option key={m.value} value={m.value}>
                  <AgentModelLabel model={m} />
                </option>
              ))}
            </Select>
          </SettingsRow>
          <SettingsRow
            label={t('settings.ai.clear')}
            description={t(cleared === 'done' ? 'settings.ai.cleared' : 'settings.ai.clearHint')}
            controlId="ai-clear"
          >
            <Button
              id="ai-clear"
              variant="secondary"
              size="sm"
              disabled={cleared === 'busy'}
              aria-busy={cleared === 'busy'}
              onClick={() => {
                setCleared('busy')
                void window.marky.agentClear().then((done) => setCleared(done ? 'done' : null))
              }}
            >
              {t('settings.ai.clearAction')}
            </Button>
          </SettingsRow>
        </div>
      </SettingsSection>
    </>
  )
}
