import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { RecentEntry } from '../../../shared/recent-files'
import { findRecentFiles } from '../recent/quick-open'
import { CloseIcon, IconButton, PinIcon, SearchIcon, TextInput } from './ui'
import './QuickOpen.css'

interface Props {
  trigger: HTMLElement | null
  focusRequest: number
  onClose: () => void
}

export default function QuickOpen({ trigger, focusRequest, onClose }: Props): JSX.Element {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const pointerStart = useRef<EventTarget | null>(null)
  const submitting = useRef(false)
  const [entries, setEntries] = useState<RecentEntry[]>([])
  const [query, setQuery] = useState('')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)
  const [failed, setFailed] = useState(false)
  const matches = useMemo(() => findRecentFiles(entries, query), [entries, query])
  const index = Math.max(
    0,
    matches.findIndex((entry) => entry.path === selectedPath)
  )

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    inputRef.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [focusRequest])

  useLayoutEffect(() => {
    // A native error dialog returns after loading ends; focus after the input is enabled again.
    if (!opening) inputRef.current?.focus({ preventScroll: true })
  }, [opening])

  useEffect(() => {
    let active = true
    let updated = false
    const off = window.marky.onRecentUpdated((next) => {
      updated = true
      setEntries(next)
      setLoading(false)
      setFailed(false)
    })
    void window.marky.listRecent().then(
      (next) => {
        if (!active || updated) return
        setEntries(next)
        setLoading(false)
      },
      () => {
        if (!active || updated) return
        setLoading(false)
        setFailed(true)
      }
    )
    return () => {
      active = false
      off()
    }
  }, [])

  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index, matches])

  const open = async (entry: RecentEntry): Promise<void> => {
    if (submitting.current) return
    submitting.current = true
    setOpening(true)
    setFailed(false)
    try {
      // App closes the panel only when a file is actually opened. A failed load keeps this query.
      await window.marky.openRecent(entry.path)
    } catch {
      setFailed(true)
    } finally {
      submitting.current = false
      setOpening(false)
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="quick-open-overlay"
      aria-label={t('quickOpen.title')}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onPointerDown={(event) => {
        pointerStart.current = event.target
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && event.target === pointerStart.current) onClose()
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (!matches.length || opening) return
          const next =
            (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
          setSelectedPath(matches[next].path)
        } else if (event.key === 'Enter' && event.target === inputRef.current) {
          event.preventDefault()
          if (matches[index]) void open(matches[index])
        }
      }}
    >
      <div className="quick-open">
        <div className="quick-open-field">
          <SearchIcon className="shrink-0 text-muted" />
          <TextInput
            ref={inputRef}
            role="combobox"
            aria-label={t('quickOpen.placeholder')}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="quick-open-results"
            aria-activedescendant={matches[index] ? `quick-open-option-${index}` : undefined}
            className="quick-open-input"
            placeholder={t('quickOpen.placeholder')}
            value={query}
            autoComplete="off"
            spellCheck={false}
            disabled={opening}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedPath(null)
            }}
          />
          <IconButton size="sm" label={t('quickOpen.close')} title="Esc" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        <div
          ref={listRef}
          id="quick-open-results"
          className="quick-open-results"
          role="listbox"
          aria-label={t('quickOpen.title')}
          aria-busy={loading || opening}
        >
          {[true, false].map((pinned) => {
            const group = matches
              .map((entry, optionIndex) => ({ entry, optionIndex }))
              .filter(({ entry }) => entry.pinned === pinned)
            if (!group.length) return null
            const labelId = `quick-open-${pinned ? 'pinned' : 'recent'}`
            return (
              <div key={labelId} role="group" aria-labelledby={labelId}>
                <div id={labelId} className="quick-open-group">
                  {t(pinned ? 'home.pinnedFiles' : 'home.recent')}
                </div>
                {group.map(({ entry, optionIndex }) => {
                  return (
                    <div
                      key={entry.path}
                      id={`quick-open-option-${optionIndex}`}
                      role="option"
                      aria-selected={optionIndex === index}
                      className="quick-open-option"
                      title={entry.path}
                      onMouseMove={() => {
                        if (!opening) setSelectedPath(entry.path)
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void open(entry)}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-ui-body text-ink">{entry.name}</span>
                        {pinned && <PinIcon className="h-3 w-3 shrink-0 text-muted" />}
                      </span>
                      <span className="quick-open-path block truncate text-ui-caption text-muted">
                        <bdi>{entry.path}</bdi>
                      </span>
                    </div>
                  )
                })}
              </div>
            )
          })}
          {!matches.length && (
            <p className="quick-open-empty" role="status">
              {t(
                loading
                  ? 'quickOpen.loading'
                  : failed
                    ? 'quickOpen.failed'
                    : entries.length
                      ? 'quickOpen.noResults'
                      : 'quickOpen.empty'
              )}
            </p>
          )}
        </div>
        {(opening || (failed && matches.length > 0)) && (
          <p className="quick-open-status" role={failed ? 'alert' : 'status'}>
            {t(failed ? 'quickOpen.failed' : 'quickOpen.opening')}
          </p>
        )}
      </div>
    </dialog>,
    document.body
  )
}
