import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { goToLine, lastLine } from '../code/line-places'
import { parseLineTarget } from '../code/lines'
import { CloseIcon, IconButton, TextInput } from './ui'
import './DocumentSearchBar.css'

interface Props {
  articleRef: RefObject<HTMLElement>
  /** Something covers the document. */
  suspended: boolean
  /** The search bar has the same place: only one of the two shows. */
  searchOpen: boolean
  closeSearch: () => void
}

/** Ctrl+G in a code file: a small field for a line number. */
export default function GoToLine({
  articleRef,
  suspended,
  searchOpen,
  closeSearch
}: Props): JSX.Element | null {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [last, setLast] = useState(1)

  const file = useCallback(() => articleRef.current?.querySelector('.code-file'), [articleRef])

  useEffect(
    () =>
      window.marky.onGoToLine(() => {
        const element = file()
        if (suspended || !element) return
        if (searchOpen) closeSearch()
        setLast(lastLine(element))
        setOpen(true)
        inputRef.current?.focus()
        inputRef.current?.select()
      }),
    [suspended, searchOpen, closeSearch, file]
  )
  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])
  useEffect(() => {
    if (searchOpen) setOpen(false)
  }, [searchOpen])

  const close = useCallback(() => {
    setOpen(false)
    setInput('')
    articleRef.current?.focus({ preventScroll: true })
  }, [articleRef])

  useEffect(() => {
    if (!open || suspended) return
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      close()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open, suspended, close])

  const go = (): void => {
    const element = file()
    const scroller = articleRef.current?.parentElement
    const target = parseLineTarget(input)
    if (!element || !scroller || !target) return
    close()
    goToLine(element, scroller, target)
  }

  if (!open) return null
  return (
    <div className="absolute right-3 top-12 z-20 w-72 max-w-[calc(100%-24px)]">
      <form
        aria-label={t('goToLine.title')}
        className="document-search flex h-8 w-full min-w-0 items-center gap-1 rounded-field border border-control-line/40 bg-canvas px-1 text-muted shadow-sm transition-colors focus-within:border-focus/25"
        onSubmit={(event) => {
          event.preventDefault()
          go()
        }}
      >
        <TextInput
          ref={inputRef}
          type="text"
          inputMode="numeric"
          aria-label={t('goToLine.title')}
          placeholder={t('goToLine.placeholder')}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="document-search-input ml-1 flex-1"
        />
        <span className="shrink-0 whitespace-nowrap px-1 text-ui-caption tabular-nums text-muted">
          {`1–${last}`}
        </span>
        <IconButton
          size="sm"
          type="button"
          onClick={close}
          label={t('goToLine.close')}
          title={t('goToLine.closeHint')}
        >
          <CloseIcon />
        </IconButton>
      </form>
    </div>
  )
}
