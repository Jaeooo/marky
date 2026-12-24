import { useTranslation } from 'react-i18next'
import { formatShortcut, SHORTCUTS } from '../../../../shared/shortcuts'
import { Kbd } from '../ui'

const groups = [
  {
    title: 'settings.shortcuts.files',
    entries: [
      ['menu.open', SHORTCUTS.open],
      ['quickOpen.title', SHORTCUTS.quickOpen],
      ['menu.newWindow', SHORTCUTS.newWindow],
      ...(window.marky.tabbed
        ? ([
            ['menu.newTab', SHORTCUTS.newTab],
            ['menu.reopenClosed', SHORTCUTS.reopenClosed],
            ['menu.nextTab', SHORTCUTS.nextTab],
            ['menu.previousTab', SHORTCUTS.previousTab],
            ['menu.split', SHORTCUTS.split]
          ] as const)
        : []),
      ['menu.close', SHORTCUTS.close],
      ['output.print', SHORTCUTS.print],
      ['menu.documentInfo', SHORTCUTS.documentInfo],
      ['settings.title', SHORTCUTS.settings]
    ]
  },
  {
    title: 'settings.shortcuts.document',
    entries: [
      ['search.title', SHORTCUTS.find],
      ['goToLine.menu', SHORTCUTS.goToLine],
      ['navigation.back', SHORTCUTS.back],
      ['navigation.forward', SHORTCUTS.forward],
      ['changes.next', SHORTCUTS.nextChange],
      ['changes.previous', SHORTCUTS.previousChange],
      ['viewer.zoomIn', SHORTCUTS.zoomIn],
      ['viewer.zoomOut', SHORTCUTS.zoomOut],
      ['viewer.zoomReset', SHORTCUTS.zoomReset],
      ['menu.rotatePdf', SHORTCUTS.rotatePdf],
      ['viewer.zoomArea', 'CmdOrCtrl+Click'],
      ['menu.addBookmark', SHORTCUTS.bookmark],
      ['menu.highlight', SHORTCUTS.highlight],
      ['menu.toggleSidebar', SHORTCUTS.sidebar],
      ['menu.toggleAgent', SHORTCUTS.agent],
      ['menu.focusMode', SHORTCUTS.focusMode],
      ['menu.toggleTheme', SHORTCUTS.theme],
      // Windows has no clear theme, so no transparency keys.
      ...(window.marky.tabbed
        ? []
        : ([
            ['menu.moreTransparent', SHORTCUTS.moreTransparent],
            ['menu.lessTransparent', SHORTCUTS.lessTransparent]
          ] as const))
    ]
  },
  {
    title: 'settings.shortcuts.search',
    entries: [
      ['search.next', 'Enter'],
      ['search.previous', 'Shift+Enter'],
      ['search.next', SHORTCUTS.findNext],
      ['search.previous', SHORTCUTS.findPrevious],
      ['search.list', '↓'],
      ['search.matchCase', SHORTCUTS.matchCase],
      ['search.wholeWord', SHORTCUTS.wholeWord],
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

/** Searchable by the settings page: every shortcut label. */
export const SHORTCUT_LABELS = groups.flatMap((group) => group.entries.map(([label]) => label))

export default function ShortcutGuide(): JSX.Element {
  const { t } = useTranslation()
  const isMac = navigator.platform.toLowerCase().includes('mac')
  return (
    <>
      <p className="-mt-4 text-ui-caption text-muted">{t('settings.shortcuts.hint')}</p>
      <div className="mt-6 space-y-6">
        {groups.map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h2 className="mb-2 text-ui-caption font-medium text-muted">{t(group.title)}</h2>
            <dl>
              {group.entries.map(([label, accelerator]) => (
                <div
                  key={`${label} ${accelerator}`}
                  className="flex min-h-8 items-center justify-between gap-4 py-1"
                >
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
    </>
  )
}
