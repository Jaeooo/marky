import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { IconButton } from './ui'
import { ChevronLeftIcon, NewChatIcon } from './ui/Icons'

/**
 * The Ask panel's top row: the conversation's title, which opens the list of this
 * document's conversations, and the new-chat button. In the tab bar on Windows.
 */
export default function ChatTitle({
  title,
  style
}: {
  title: string
  style?: CSSProperties
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <button
        type="button"
        style={style}
        aria-haspopup="menu"
        className="flex min-w-0 items-center gap-1.5 rounded-field px-2 py-1 text-ui-body text-ink outline-none hover:bg-ink/[0.06] focus-visible:bg-ink/[0.06]"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          window.marky.showChatMenu(rect.left, rect.bottom)
        }}
      >
        <span className="truncate">{title || t('agent.newSession')}</span>
        <ChevronLeftIcon className="h-3 w-3 shrink-0 -rotate-90 text-muted" />
      </button>
      <span className="flex-1" />
      <IconButton
        style={style}
        label={t('agent.newSession')}
        title={t('agent.newSession')}
        onClick={() => window.marky.newChat()}
      >
        <NewChatIcon />
      </IconButton>
    </>
  )
}
