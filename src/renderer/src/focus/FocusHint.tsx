import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

const HINT_MS = 4000

/** Says once, as focus mode begins, how it ends and where the bars are. */
export default function FocusHint(): JSX.Element | null {
  const { t } = useTranslation()
  const [shown, setShown] = useState(false)
  useEffect(
    () =>
      window.marky.onFocusMode((state) =>
        setShown((was) => Boolean(state.hint) || (was && state.on && !state.show))
      ),
    []
  )
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setShown(false), HINT_MS)
    return () => clearTimeout(timer)
  }, [shown])
  if (!shown) return null
  return (
    <p
      role="status"
      className="pointer-events-none absolute bottom-6 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-3 py-1 text-ui-caption text-canvas shadow-lg"
    >
      {t('viewer.focusHint')}
    </p>
  )
}
