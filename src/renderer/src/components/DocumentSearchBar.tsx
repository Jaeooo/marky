import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeftIcon, CloseIcon, IconButton, SearchIcon, TextInput } from './ui'
import './DocumentSearchBar.css'

export interface DocumentSearchBarProps {
  query: string
  activeIndex: number
  total: number
  focusRequest: number
  pending?: boolean
  failed?: boolean
  onQueryChange: (query: string) => void
  onMove: (direction: 1 | -1) => void
  onClose: () => void
}

export default function DocumentSearchBar({
  query,
  activeIndex,
  total,
  focusRequest,
  pending = false,
  failed = false,
  onQueryChange,
  onMove,
  onClose
}: DocumentSearchBarProps): JSX.Element {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusRequest])

  const status = query.trim()
    ? failed
      ? t('search.unavailable')
      : pending
        ? t('search.pending')
        : total
          ? `${activeIndex + 1} / ${total}`
          : t('search.noResults')
    : ''

  return (
    <section
      aria-label={t('search.title')}
      className="document-search flex h-8 w-full min-w-0 items-center gap-1 rounded-field border border-control-line/40 bg-canvas px-1 text-muted shadow-sm transition-colors focus-within:border-focus/25"
      onKeyDown={(event) => {
        if (event.isDefaultPrevented() || event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === 'Enter' && event.target === inputRef.current) {
          event.preventDefault()
          if (total && !pending && !failed) onMove(event.shiftKey ? -1 : 1)
        }
      }}
    >
      <SearchIcon className="ml-1 shrink-0" />
      <TextInput
        ref={inputRef}
        type="text"
        aria-label={t('search.title')}
        placeholder={t('search.placeholder')}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="document-search-input flex-1"
      />
      <div className="flex shrink-0 items-center">
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="document-search-status whitespace-nowrap px-1 text-center text-ui-caption tabular-nums text-muted"
        >
          {status}
        </span>
        <IconButton
          size="sm"
          onClick={() => onMove(-1)}
          disabled={!total || pending || failed}
          label={t('search.previous')}
          title={t('search.previousHint')}
        >
          <ChevronLeftIcon className="rotate-90" />
        </IconButton>
        <IconButton
          size="sm"
          onClick={() => onMove(1)}
          disabled={!total || pending || failed}
          label={t('search.next')}
          title={t('search.nextHint')}
        >
          <ChevronLeftIcon className="-rotate-90" />
        </IconButton>
        <IconButton
          size="sm"
          onClick={onClose}
          label={t('search.close')}
          title={t('search.closeHint')}
        >
          <CloseIcon />
        </IconButton>
      </div>
    </section>
  )
}
