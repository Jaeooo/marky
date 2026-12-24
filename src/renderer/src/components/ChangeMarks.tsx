import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { allChanges, diffLines, newLineOf } from '../changes/diff-lines'
import { Places, type Mark } from '../changes/places'
import { readSource, type Source } from '../changes/source'
import { ChevronLeftIcon, CloseIcon, IconButton } from './ui'
import './ChangeMarks.css'

const WORDS = 'muni-change'
/** How long the note stays when nobody uses it. The marks stay. */
const NOTE_MS = 12_000
/** From the text to the bar beside it, at 100%. */
const MARGIN = 15

interface Props {
  path: string
  content: string
  zoom: number
  articleRef: RefObject<HTMLElement>
  scrollRef: RefObject<HTMLElement>
  /** Something covers the document. */
  suspended: boolean
}

type Placed = Mark & { left: number }

/**
 * What changed in the open file since the reader opened it or last closed the note. Several
 * saves count together. Drawn over the page: the document, its search and its print-out stay
 * as they are.
 */
export default function ChangeMarks({
  path,
  content,
  zoom,
  articleRef,
  scrollRef,
  suspended
}: Props): JSX.Element | null {
  const { t } = useTranslation()
  const [seen, setSeen] = useState(content)
  const [noteOpen, setNoteOpen] = useState(false)
  const [held, setHeld] = useState(false)
  const [current, setCurrent] = useState(-1)
  const [marks, setMarks] = useState<Placed[]>([])

  const { before, after, changes } = useMemo(() => {
    const before = readSource(seen)
    if (seen === content) return { before, after: before, changes: [] }
    const after = readSource(content)
    return { before, after, changes: diffLines(before.lines, after.lines) }
  }, [seen, content])
  // A log that a program keeps writing is no news: its new lines get a bar and no note.
  const grows = after.file && changes.length === 1 && changes[0].oldStart === before.lines.length

  // The line at the top of the window, taken before the new text is drawn.
  const place = useRef<{ source: Source; line: number; into: number } | null>(null)
  const shown = useRef(content)
  useEffect(() => {
    const offOpened = window.marky.onFileOpened((data) => {
      if (data.path !== path) return
      setSeen(data.content)
      setNoteOpen(false)
    })
    const offChanged = window.marky.onFileChanged((data) => {
      const article = articleRef.current
      const scroller = scrollRef.current
      if (data.path !== path || !article || !scroller || scroller.scrollTop < 1) return
      const source = readSource(shown.current)
      const at = new Places(article, source).lineAt(scroller.getBoundingClientRect().top)
      place.current = at && { source, ...at }
    })
    return () => {
      offOpened()
      offChanged()
    }
  }, [path, articleRef, scrollRef])

  useLayoutEffect(() => {
    shown.current = content
    const kept = place.current
    const article = articleRef.current
    const scroller = scrollRef.current
    place.current = null
    if (!kept || !article || !scroller) return
    const source = readSource(content)
    const line = newLineOf(allChanges(kept.source.lines, source.lines), kept.line)
    const top = new Places(article, source).topOf(line)
    if (top !== null) scroller.scrollTop += top + kept.into - scroller.getBoundingClientRect().top
  }, [content, articleRef, scrollRef])

  useLayoutEffect(() => {
    const article = articleRef.current
    const scroller = scrollRef.current
    setCurrent(-1)
    if (!changes.length || !article || !scroller) {
      setMarks([])
      return
    }
    const measure = (): void => {
      const places = new Places(article, after)
      const view = scroller.getBoundingClientRect()
      const box = article.getBoundingClientRect()
      const left =
        box.left -
        view.left +
        scroller.scrollLeft +
        (parseFloat(getComputedStyle(article).paddingLeft) - MARGIN) * zoom
      const down = scroller.scrollTop - view.top
      setMarks(
        changes.flatMap((change) => {
          const mark = places.mark(change)
          return mark ? [{ ...mark, left, top: mark.top + down, bottom: mark.bottom + down }] : []
        })
      )
      const ranges = changes.flatMap((change) => places.words(change, before.lines))
      const words = new Highlight(...ranges)
      // Under the reader's highlights and search matches.
      words.priority = -1
      CSS.highlights.set(WORDS, words)
    }
    measure()
    // Diagrams, pictures and colors come later, and the window and the zoom change.
    let frame = 0
    const soon = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const resize = new ResizeObserver(soon)
    resize.observe(article)
    resize.observe(scroller)
    const redraw = new MutationObserver(soon)
    redraw.observe(article, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      redraw.disconnect()
      CSS.highlights.delete(WORDS)
    }
  }, [changes, before, after, zoom, articleRef, scrollRef])

  useEffect(() => {
    if (!noteOpen) setHeld(false)
  }, [noteOpen])
  useEffect(() => setNoteOpen(changes.length > 0 && !grows), [changes, grows])
  // It waits for a reader who is in another tab or window.
  useEffect(() => {
    if (!noteOpen || held) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const count = (): void => {
      clearTimeout(timer)
      if (document.visibilityState === 'visible' && document.hasFocus())
        timer = setTimeout(() => setNoteOpen(false), NOTE_MS)
    }
    count()
    document.addEventListener('visibilitychange', count)
    window.addEventListener('focus', count)
    window.addEventListener('blur', count)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', count)
      window.removeEventListener('focus', count)
      window.removeEventListener('blur', count)
    }
  }, [noteOpen, held, changes, current])

  const show = useCallback(
    (index: number) => {
      setCurrent(index)
      setNoteOpen(true)
      const scroller = scrollRef.current
      if (scroller) scroller.scrollTop = marks[index].top - scroller.clientHeight / 3
    },
    [marks, scrollRef]
  )
  const move = useCallback(
    (direction: 1 | -1) => {
      const scroller = scrollRef.current
      if (!marks.length || !scroller) return
      if (current >= 0) return show((current + direction + marks.length) % marks.length)
      // The first one from here on, or the last one before.
      const next = marks.findIndex(({ bottom }) => bottom >= scroller.scrollTop)
      if (direction > 0) show(Math.max(0, next))
      else show((next < 0 ? marks.length : next || marks.length) - 1)
    },
    [current, marks, scrollRef, show]
  )
  useEffect(() => {
    if (suspended) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'F7' || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      move(event.shiftKey ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [move, suspended])

  if (!marks.length || !scrollRef.current) return null
  const total = marks.length
  return (
    <>
      {createPortal(
        marks.map(({ kind, lines, left, top, bottom }, i) => (
          <button
            key={i}
            type="button"
            tabIndex={-1}
            className="change-mark"
            data-kind={kind}
            aria-current={i === current}
            aria-label={t(`changes.${kind}`, { count: lines })}
            title={t(`changes.${kind}`, { count: lines })}
            style={{ left, top, height: kind === 'removed' ? undefined : bottom - top }}
            onClick={() => {
              setCurrent(i)
              setNoteOpen(true)
            }}
          />
        )),
        scrollRef.current
      )}
      {noteOpen && (
        <div
          role="status"
          className="change-note absolute bottom-4 right-5 z-20 flex h-8 items-center gap-0.5 rounded-field border border-control-line/40 bg-canvas pl-3 pr-1 text-ui-caption tabular-nums text-muted shadow-sm"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
        >
          <span className="mr-1 whitespace-nowrap">
            {current < 0 ? t('changes.count', { count: total }) : `${current + 1} / ${total}`}
          </span>
          <IconButton
            size="sm"
            onClick={() => move(-1)}
            label={t('changes.previous')}
            title={t('changes.previousHint')}
          >
            <ChevronLeftIcon className="rotate-90" />
          </IconButton>
          <IconButton
            size="sm"
            onClick={() => move(1)}
            label={t('changes.next')}
            title={t('changes.nextHint')}
          >
            <ChevronLeftIcon className="-rotate-90" />
          </IconButton>
          <IconButton
            size="sm"
            onClick={() => setSeen(content)}
            label={t('changes.close')}
            title={t('changes.close')}
          >
            <CloseIcon />
          </IconButton>
        </div>
      )}
    </>
  )
}
