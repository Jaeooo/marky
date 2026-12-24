import { useEffect, useState, type RefObject } from 'react'
import type { Heading } from '../components/Sidebar'
import { findActiveHeading } from './active-heading'

interface Options {
  articleRef: RefObject<HTMLElement>
  scrollRef: RefObject<HTMLDivElement>
  documentKey: string | null
  headings: Heading[]
  zoom: number
  suspended: boolean
}

export function useActiveHeading({
  articleRef,
  scrollRef,
  documentKey,
  headings,
  zoom,
  suspended
}: Options): string | null {
  const [active, setActive] = useState<{ documentKey: string; id: string | null } | null>(null)

  useEffect(() => {
    const article = articleRef.current
    const scroller = scrollRef.current
    if (!documentKey || !article || !scroller || !headings.length) {
      setActive(null)
      return
    }
    if (suspended) return

    const ids = new Set(headings.map((heading) => heading.id))
    let elements: HTMLElement[] = []
    let shown: HTMLElement[] = []
    // Each heading's top in scroll coordinates, measured when the layout changes, so a
    // scroll frame does arithmetic instead of measuring every heading.
    let offsets: number[] | null = null
    let frame = 0
    let mutationTimer: ReturnType<typeof setTimeout> | undefined
    const collectHeadings = (): void => {
      elements = Array.from(article.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')).filter(
        (heading) => ids.has(heading.id)
      )
      offsets = null
    }
    const update = (): void => {
      frame = 0
      if (!offsets) {
        // A heading in a folded section has no place.
        shown = elements.filter((heading) => heading.getClientRects().length)
        offsets = shown.map((heading) => heading.getBoundingClientRect().top + scroller.scrollTop)
      }
      const measured = offsets
      const id = findActiveHeading(
        shown.map((heading, i) => ({ id: heading.id, top: measured[i] - scroller.scrollTop })),
        {
          top: scroller.getBoundingClientRect().top + scroller.clientTop,
          height: scroller.clientHeight,
          scrollTop: scroller.scrollTop,
          scrollHeight: scroller.scrollHeight
        }
      )
      setActive((previous) =>
        previous?.documentKey === documentKey && previous.id === id ? previous : { documentKey, id }
      )
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    collectHeadings()
    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(() => {
      offsets = null
      schedule()
    })
    resize.observe(scroller)
    resize.observe(article)
    // Coalesce token/diagram DOM bursts; scrolling and actual size changes stay immediate.
    const mutations = new MutationObserver(() => {
      clearTimeout(mutationTimer)
      mutationTimer = setTimeout(() => {
        collectHeadings()
        schedule()
      }, 100)
    })
    mutations.observe(article, { childList: true, subtree: true, characterData: true })

    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(mutationTimer)
      scroller.removeEventListener('scroll', schedule)
      resize.disconnect()
      mutations.disconnect()
    }
  }, [articleRef, scrollRef, documentKey, headings, zoom, suspended])

  return active?.documentKey === documentKey ? active.id : null
}
