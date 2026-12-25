import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './ui'
import { TextInput } from './ui/Controls'

/** Asks for the password of a protected file, over the reading area. */
export default function PdfPassword({
  wrong,
  onSubmit
}: {
  wrong: boolean
  onSubmit: (password: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const id = useId()
  return (
    <form
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-canvas p-6 text-ui-body text-ink"
      onSubmit={(e) => {
        e.preventDefault()
        const password = String(new FormData(e.currentTarget).get('password') ?? '')
        if (password) onSubmit(password)
      }}
    >
      <p>{t('viewer.password.title')}</p>
      <div className="flex w-72 max-w-full items-center gap-2">
        <TextInput
          type="password"
          name="password"
          autoFocus
          className="min-w-0 flex-1"
          aria-label={t('viewer.password.label')}
          placeholder={t('viewer.password.label')}
          aria-invalid={wrong}
          aria-describedby={wrong ? id : undefined}
        />
        <Button type="submit" variant="primary">
          {t('viewer.password.open')}
        </Button>
      </div>
      {wrong && (
        <p id={id} role="alert" className="text-danger">
          {t('viewer.password.wrong')}
        </p>
      )}
    </form>
  )
}
