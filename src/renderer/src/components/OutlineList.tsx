import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildOutline,
  foldableKeys,
  matchingRows,
  unfoldedRows,
  visibleEntry
} from '../headings/outline-tree'
import type { Heading } from './Sidebar'
import TreeGuides, { outlineGuides, treeIndent } from './TreeGuides'
import { Button, FoldAllIcon, IconButton, TextInput, UnfoldAllIcon } from './ui'

/** Shorter outlines are a plain list, without filter and folding. */
const LONG_OUTLINE = 12
const NONE: ReadonlySet<string> = new Set()

// Kept while the app runs: the list unmounts when the reader looks at another sidebar tab.
const foldedByDocument = new Map<string | null, ReadonlySet<string>>()

interface Props {
  headings: Heading[]
  path: string | null
  activeHeadingId: string | null
  onSelect: (id: string) => void
}

/** The document's table of contents. Mount it with a key per document. */
export default memo(function OutlineList({
  headings,
  path,
  activeHeadingId,
  onSelect
}: Props): JSX.Element {
  const { t } = useTranslation()
  const listRef = useRef<HTMLUListElement>(null)
  const fieldRef = useRef<HTMLInputElement>(null)
  const long = headings.length >= LONG_OUTLINE
  const entries = useMemo(() => buildOutline(headings), [headings])
  const foldable = useMemo(() => foldableKeys(entries), [entries])

  const [saved, setSaved] = useState<ReadonlySet<string>>(
    () =>
      foldedByDocument.get(path) ??
      new Set(
        entries.flatMap(({ key }, i) => (headings[i].folded && foldable.has(key) ? [key] : []))
      )
  )
  useEffect(() => void foldedByDocument.set(path, saved), [path, saved])
  const folded = long ? saved : NONE
  const [typed, setTyped] = useState('')
  const query = long ? typed.trim() : ''
  const filtering = query !== ''

  const rows = useMemo(
    () => (filtering ? matchingRows(entries, query) : unfoldedRows(entries, folded)),
    [entries, filtering, query, folded]
  )
  const guides = useMemo(
    () =>
      outlineGuides(
        rows.map(({ index }) => entries[index].depth),
        0
      ),
    [rows, entries]
  )
  const anyOpen = rows.some(
    ({ index }) => foldable.has(entries[index].key) && !folded.has(entries[index].key)
  )
  const activeIndex = headings.findIndex((h) => h.id === activeHeadingId)
  const marked = filtering ? activeIndex : visibleEntry(entries, folded, activeIndex)

  const toggle = useCallback(
    (key: string) =>
      setSaved((current) => {
        const next = new Set(current)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    []
  )
  // Counted, so that the list goes to the current entry then, and not when one entry is folded.
  const [foldedAll, setFoldedAll] = useState(0)
  const toggleAll = (): void => {
    setSaved(anyOpen ? foldable : NONE)
    setFoldedAll((n) => n + 1)
  }

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [query])
  useEffect(() => {
    const list = listRef.current
    // The matches start at the top, wherever the current entry is.
    if (!list || filtering) return
    const reveal = (): void => {
      const item = list.querySelector('[aria-current]')
      if (!item) return
      const viewport = list.getBoundingClientRect()
      const bounds = item.getBoundingClientRect()
      // Scroll only the TOC; scrollIntoView could also move the document or window.
      if (bounds.top < viewport.top + 4) list.scrollTop += bounds.top - viewport.top - 4
      else if (bounds.bottom > viewport.bottom - 4) {
        list.scrollTop += bounds.bottom - viewport.bottom + 4
      }
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(list)
    return () => resize.disconnect()
  }, [activeHeadingId, headings, filtering, foldedAll])

  const onRowKey = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    // After a click on an entry the arrows still turn a PDF's pages.
    const button = event.target as HTMLElement
    if (!long || !button.matches(':focus-visible')) return
    event.preventDefault()
    const position = [...event.currentTarget.children].indexOf(button.parentElement as Element)
    const { key, hasChildren, parent } = entries[rows[position].index]
    const open = hasChildren && !filtering && !folded.has(key)
    if (event.key === 'ArrowRight') {
      if (hasChildren && !filtering && !open) toggle(key)
    } else if (open) toggle(key)
    else {
      const up = rows.findIndex(({ index }) => index === parent)
      event.currentTarget.children[up]?.querySelector('button')?.focus()
    }
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !filtering || event.nativeEvent.isComposing) return
        event.preventDefault()
        setTyped('')
        fieldRef.current?.focus()
      }}
    >
      {long && (
        <div className="sidebar-field flex items-center gap-1">
          <TextInput
            ref={fieldRef}
            type="search"
            className="flex-1"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !filtering || e.nativeEvent.isComposing) return
              const first = rows.find((row) => !row.context)
              if (first) onSelect(headings[first.index].id)
            }}
            placeholder={t('viewer.filterOutline')}
            aria-label={t('viewer.filterOutline')}
          />
          {foldable.size > 0 && (
            <IconButton
              size="sm"
              label={t(anyOpen || filtering ? 'viewer.foldOutline' : 'viewer.unfoldOutline')}
              title={t(anyOpen || filtering ? 'viewer.foldOutline' : 'viewer.unfoldOutline')}
              disabled={filtering}
              onClick={toggleAll}
            >
              {anyOpen || filtering ? <FoldAllIcon /> : <UnfoldAllIcon />}
            </IconButton>
          )}
        </div>
      )}
      <ul ref={listRef} className="sidebar-list" onKeyDown={onRowKey}>
        {filtering && rows.length === 0 && (
          <li className="sidebar-note">{t('viewer.searchFolderEmpty')}</li>
        )}
        {rows.map(({ index, context }, i) => {
          const { key, depth, hasChildren } = entries[index]
          return (
            <OutlineItem
              key={key}
              id={headings[index].id}
              foldKey={key}
              text={headings[index].text || t('viewer.untitledHeading')}
              depth={depth}
              guides={guides[i]}
              open={long && hasChildren && !filtering ? !folded.has(key) : undefined}
              current={index === marked}
              match={filtering && !context}
              onSelect={onSelect}
              onToggle={toggle}
            />
          )
        })}
      </ul>
    </div>
  )
})

interface ItemProps {
  id: string
  foldKey: string
  text: string
  depth: number
  guides: boolean[]
  /** Missing: nothing to fold. */
  open: boolean | undefined
  current: boolean
  match: boolean
  onSelect: (id: string) => void
  onToggle: (key: string) => void
}

const OutlineItem = memo(function OutlineItem({
  id,
  foldKey,
  text,
  depth,
  guides,
  open,
  current,
  match,
  onSelect,
  onToggle
}: ItemProps): JSX.Element {
  return (
    <li className="outline-item">
      <Button
        size="none"
        onClick={() => onSelect(id)}
        aria-current={current ? 'location' : undefined}
        aria-expanded={open}
        className={`sidebar-row truncate ${match ? 'text-ink' : ''}`}
        style={{ paddingLeft: treeIndent(depth) }}
      >
        <TreeGuides continues={guides} />
        {open !== undefined && (
          <span
            className="tree-fold"
            aria-hidden="true"
            // The focus stays in the document.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation()
              onToggle(foldKey)
            }}
          >
            {open ? '▾ ' : '▸ '}
          </span>
        )}
        {text}
      </Button>
    </li>
  )
})
