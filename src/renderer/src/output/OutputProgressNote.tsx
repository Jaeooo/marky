import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { OutputProgress } from '../../../shared/document-output'
import { Button } from '../components/ui'

/** While a long PDF is prepared for printing: how far it is, and a way out. */
export default function OutputProgressNote(): JSX.Element | null {
  const { t } = useTranslation()
  const [progress, setProgress] = useState<OutputProgress>(null)
  useEffect(() => window.marky.onOutputProgress(setProgress), [])
  if (!progress) return null
  return (
    <div className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-field border border-line bg-panel py-1 pl-3 pr-1 text-ui-caption text-muted shadow-md">
      <span role="status">{t('output.preparing')}</span>
      <span className="tabular-nums">
        {progress.done} / {progress.total}
      </span>
      <Button size="sm" onClick={() => window.marky.cancelOutput()}>
        {t('output.cancel')}
      </Button>
    </div>
  )
}
