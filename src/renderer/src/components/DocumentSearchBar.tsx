import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SearchMatches } from '../search/match-list'
import SearchMatchList, { matchRowId } from './SearchMatchList'
import { formatShortcut, SHORTCUTS } from '../../../shared/shortcuts'
import { toggleSearchOption, useSearchOptions } from '../search/search-options'
import {
  ChevronLeftIcon,
  CloseIcon,
  IconButton,
  ListIcon,
  MatchCaseIcon,
  SearchIcon,
  TextInput,
  WholeWordIcon
} from './ui'
import './DocumentSearchBar.css'

const LIST_KEY = 'searchList'
const LIST_ID = 'document-search-list'

export interface DocumentSearchBarProps {
  query: string
  activeIndex: number
  total: number
  focusRequest: number
  pending?: boolean
  failed?: boolean
  /** False where the document's search cannot tell words apart (HTML). */
  wholeWord: boolean
  onQueryChange: (query: string) => void
  onMove: (direction: 1 | -1) => void
  onClose: () => void
  /** Both are missing where the matches cannot be listed. */
  listMatches?: () => SearchMatches | null
  onSelect?: (index: number) => void
}

export default function DocumentSearchBar({
  query,
  activeIndex,
  total,
  focusRequest,
  pending = false,
  failed = false,
  wholeWord,
  onQueryChange,
  onMove,
  onClose,
  listMatches,
  onSelect
}: DocumentSearchBarProps): JSX.Element {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [listOpen, setListOpen] = useState(() => localStorage.getItem(LIST_KEY) === '1')
  const toggleList = (): void => {
    localStorage.setItem(LIST_KEY, listOpen ? '0' : '1')
    setListOpen(!listOpen)
  }

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusRequest])

  const options = useSearchOptions()
  const isMac = navigator.platform.toLowerCase().includes('mac')

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      // The key's place, not its character: Alt types another one on a Mac, and a Korean
      // syllable is still being composed here most of the time.
      const option =
        event.code === 'KeyC'
          ? 'matchCase'
          : event.code === 'KeyW' && wholeWord
            ? 'wholeWord'
            : null
      if (!option) return
      event.preventDefault()
      if (!event.repeat) toggleSearchOption(option)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wholeWord])

  const status = query.trim()
    ? failed
      ? t('search.unavailable')
      : pending
        ? t('search.pending')
        : total
          ? `${activeIndex + 1} / ${total}`
          : t('search.noResults')
    : ''

  const showList = Boolean(listOpen && listMatches && query.trim() && !failed)

  const bar = (
    <section
      aria-label={t('search.title')}
      className="document-search flex min-h-8 w-full min-w-0 flex-wrap items-center gap-x-1 rounded-field border border-control-line/40 bg-canvas px-1 text-muted shadow-sm transition-colors focus-within:border-focus/25"
      onKeyDown={(event) => {
        if (event.isDefaultPrevented() || event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === 'Enter' && event.target === inputRef.current) {
          event.preventDefault()
          if (total && !pending && !failed) onMove(event.shiftKey ? -1 : 1)
        } else if (
          listMatches &&
          event.target === inputRef.current &&
          (event.key === 'ArrowDown' || (event.key === 'ArrowUp' && listOpen))
        ) {
          event.preventDefault()
          if (!listOpen) toggleList()
          else if (total && !pending && !failed) onMove(event.key === 'ArrowDown' ? 1 : -1)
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
        {...(showList && {
          role: 'combobox',
          'aria-expanded': true,
          'aria-controls': LIST_ID,
          'aria-activedescendant': total ? matchRowId(activeIndex) : undefined
        })}
        onChange={(event) => onQueryChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="document-search-input"
      />
      <div className="document-search-options flex shrink-0 items-center gap-0.5">
        <IconButton
          size="sm"
          onClick={() => toggleSearchOption('matchCase')}
          aria-pressed={options.matchCase}
          label={t('search.matchCase')}
          title={`${t('search.matchCase')} (${formatShortcut(SHORTCUTS.matchCase, isMac)})`}
        >
          <MatchCaseIcon />
        </IconButton>
        {wholeWord && (
          <IconButton
            size="sm"
            onClick={() => toggleSearchOption('wholeWord')}
            aria-pressed={options.wholeWord}
            label={t('search.wholeWord')}
            title={`${t('search.wholeWord')} (${formatShortcut(SHORTCUTS.wholeWord, isMac)})`}
          >
            <WholeWordIcon />
          </IconButton>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center">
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
        {listMatches && (
          <IconButton
            size="sm"
            onClick={toggleList}
            aria-pressed={listOpen}
            label={t('search.list')}
            title={t('search.listHint')}
          >
            <ListIcon />
          </IconButton>
        )}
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

  return (
    <>
      {bar}
      {showList && (
        <SearchMatchList
          id={LIST_ID}
          listMatches={listMatches!}
          activeIndex={activeIndex}
          pending={pending}
          onSelect={onSelect!}
        />
      )}
    </>
  )
}
