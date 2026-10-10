import { useId, type ReactNode } from 'react'

interface SettingsSectionProps {
  title: string
  divided?: boolean
  children: ReactNode
}

export function SettingsSection({
  title,
  divided = false,
  children
}: SettingsSectionProps): JSX.Element {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={divided ? 'mt-8 border-t border-line pt-7' : ''}>
      <h2 id={titleId} className="mb-5 text-ui-caption font-medium text-muted">
        {title}
      </h2>
      {children}
    </section>
  )
}

interface SettingsRowProps {
  label: string
  description?: string
  controlId: string
  children: ReactNode
}

export function SettingsRow({
  label,
  description,
  controlId,
  children
}: SettingsRowProps): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-5">
      <div>
        <label id={`${controlId}-label`} htmlFor={controlId} className="text-ui-body font-medium">
          {label}
        </label>
        {description && (
          <p id={`${controlId}-hint`} className="mt-1 text-ui-caption text-muted">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  )
}
