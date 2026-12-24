import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  groupOf,
  groupTops,
  ROW_HEIGHT,
  TITLE_HEIGHT,
  titleHeight,
  visibleRows,
  type SearchMatches
} from '../search/match-list'
import './SearchMatchList.css'

export const matchRowId = (index: number): string => `search-match-${index}`

interface Props {
  id: string
  listMatches: () => SearchMatches | null
  activeIndex: number
  pending: boolean
  onSelect: (index: number) => void
}

/** Every match with the words around it, by page or heading. Only the rows in view are drawn. */
export default function SearchMatchList({
  id,
  listMatches,
  activeIndex,
  pending,
  onSelect
}: Props): JSX.Element | null {
  const { t } = useTranslation()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const found = useMemo(listMatches, [listMatches])
  // While the next search runs the last list stays, so that typing does not make it blink.
  const last = useRef({ matches: found, activeIndex })
  if (!pending) last.current = { matches: found, activeIndex }
  const { matches, activeIndex: active } = last.current
  const tops = useMemo(() => groupTops(matches?.groups ?? []), [matches])

  const query = matches?.query
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || !matches) return
    const at = groupOf(matches.groups, active)
    const group = matches.groups[at]
    const top = tops[at] + titleHeight(group) + (active - group.first) * ROW_HEIGHT
    // Room for the title that sticks to the top, and for half of the next row.
    const highest = top - TITLE_HEIGHT
    const lowest = top + ROW_HEIGHT * 1.5 - scroller.clientHeight
    if (scroller.scrollTop > highest) scroller.scrollTop = highest
    else if (scroller.scrollTop < lowest) scroller.scrollTop = lowest
    setScrollTop(scroller.scrollTop)
    // Not on new `matches` alone: a late picture or a new width must not move the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, active])

  if (!matches?.groups.length) return null
  return (
    <div
      ref={scrollRef}
      id={id}
      role="listbox"
      aria-label={t('search.list')}
      aria-busy={pending}
      tabIndex={-1}
      className="search-matches"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      // The field keeps the focus, so typing and the arrow keys go on after a click.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="relative mb-1" style={{ height: tops[tops.length - 1] }}>
        {visibleRows(matches.groups, tops, scrollTop, scrollTop + window.innerHeight / 2).map(
          ({ group: at, from, to }) => {
            const group = matches.groups[at]
            const title = group.page
              ? t('agent.page', { page: group.pageLabel ?? group.page })
              : group.heading
            return (
              <div
                key={group.first}
                role="group"
                aria-label={title}
                className="absolute inset-x-0"
                style={{ top: tops[at], height: tops[at + 1] - tops[at] }}
              >
                {title && (
                  <div className="search-match-title" style={{ height: TITLE_HEIGHT }}>
                    {title}
                  </div>
                )}
                {Array.from({ length: to - from }, (_, i) => {
                  const index = group.first + from + i
                  const { before, match, after } = matches.snippet(index)
                  return (
                    <div
                      key={index}
                      id={matchRowId(index)}
                      role="option"
                      aria-selected={index === active}
                      aria-posinset={index + 1}
                      className="search-match"
                      style={{
                        top: titleHeight(group) + (from + i) * ROW_HEIGHT,
                        height: ROW_HEIGHT
                      }}
                      onClick={() => onSelect(index)}
                    >
                      <span className="line-clamp-2 break-words">
                        {before}
                        <mark>{match}</mark>
                        {after}
                      </span>
                    </div>
                  )
                })}
              </div>
            )
          }
        )}
      </div>
    </div>
  )
}
