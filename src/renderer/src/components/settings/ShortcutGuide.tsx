import { useTranslation } from 'react-i18next'
import { formatShortcut, SHORTCUTS } from '../../../../shared/shortcuts'
import { Kbd, ChevronLeftIcon } from '../ui'

const groups = [
  {
    title: 'settings.shortcuts.files',
    entries: [
      ['menu.open', SHORTCUTS.open],
      ['quickOpen.title', SHORTCUTS.quickOpen],
      ['menu.newWindow', SHORTCUTS.newWindow],
      ['menu.close', SHORTCUTS.close],
      ['output.print', SHORTCUTS.print],
      ['settings.title', SHORTCUTS.settings]
    ]
  },
  {
    title: 'settings.shortcuts.document',
    entries: [
      ['search.title', SHORTCUTS.find],
      ['navigation.back', SHORTCUTS.back],
      ['navigation.forward', SHORTCUTS.forward],
      ['viewer.zoomIn', SHORTCUTS.zoomIn],
      ['viewer.zoomOut', SHORTCUTS.zoomOut],
      ['viewer.zoomReset', SHORTCUTS.zoomReset],
      ['menu.toggleSidebar', SHORTCUTS.sidebar],
      ['menu.toggleTheme', SHORTCUTS.theme],
      ['menu.moreTransparent', SHORTCUTS.moreTransparent],
      ['menu.lessTransparent', SHORTCUTS.lessTransparent]
    ]
  },
  {
    title: 'settings.shortcuts.search',
    entries: [
      ['search.next', 'Enter'],
      ['search.previous', 'Shift+Enter'],
      ['search.close', 'Esc']
    ]
  },
  {
    title: 'settings.shortcuts.preview',
    entries: [
      ['viewer.zoomIn', 'Plus'],
      ['viewer.zoomOut', '-'],
      ['media.fit', '0'],
      ['media.close', 'Esc']
    ]
  }
] as const

export default function ShortcutGuide(): JSX.Element {
  const { t } = useTranslation()
  const isMac = navigator.platform.toLowerCase().includes('mac')
  return (
    <details className="group mt-8 border-t border-line pt-6">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-control text-ui-body font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus/60 [&::-webkit-details-marker]:hidden">
        {t('settings.shortcuts.title')}
        <ChevronLeftIcon className="-rotate-90 text-muted group-open:rotate-90" />
      </summary>
      <p className="mt-3 text-ui-caption text-muted">{t('settings.shortcuts.hint')}</p>
      <div className="mt-6 space-y-6">
        {groups.map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h2 className="mb-2 text-ui-caption font-medium text-muted">{t(group.title)}</h2>
            <dl>
              {group.entries.map(([label, accelerator]) => (
                <div key={label} className="flex min-h-8 items-center justify-between gap-4 py-1">
                  <dt className="text-ui-body">{t(label)}</dt>
                  <dd className="shrink-0">
                    <Kbd>{formatShortcut(accelerator, isMac)}</Kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </details>
  )
}
