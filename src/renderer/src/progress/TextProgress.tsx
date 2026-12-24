import { useCallback, useEffect, useState, type RefObject } from 'react'
import type { ReadingProgress } from '../../../shared/settings'
import { SKIPPED_ELEMENTS } from '../search/document-text-index'
import ProgressText, { type Place } from './ProgressText'
import {
  LONG_MINUTES,
  minutesAbove,
  readingLine,
  readingMinutes,
  scrolledPart,
  sumBlocks,
  type Blocks
} from './reading-time'

/** Diagrams and code colors rewrite the article in bursts after it shows. */
const SETTLE_MS = 300

/** What is read of a block: no hidden math, diagram styles or buttons. */
function blockText(block: Element): string {
  const walker = document.createTreeWalker(
    block,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) =>
      node instanceof Element
        ? node.matches(SKIPPED_ELEMENTS)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP
        : NodeFilter.FILTER_ACCEPT
  )
  let text = ''
  while (walker.nextNode()) text += walker.currentNode.nodeValue
  return text
}

/** A file of code is one block, and is not read from top to bottom. */
const isCodeFile = (article: Element): boolean =>
  article.childElementCount === 1 &&
  article.firstElementChild!.matches('.code-block:not([data-language="text"])')

/** Progress in a Markdown or text document. */
export default function TextProgress({
  articleRef,
  scrollRef,
  slot,
  mode
}: {
  articleRef: RefObject<HTMLElement>
  scrollRef: RefObject<HTMLElement>
  slot: HTMLElement
  mode: Exclude<ReadingProgress, 'off'>
}): JSX.Element | null {
  const [measured, setMeasured] = useState<Blocks | null>(null)
  const scroller = scrollRef.current

  // The text is counted while the page is idle, a few blocks at a time, and the blocks are
  // measured only when the layout changed. A scroll then only looks up a number.
  useEffect(() => {
    if (!scroller) return
    let article: HTMLElement | null = null
    let blocks: Element[] = []
    let minutes: number[] = []
    let idle = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const measure = (): void => {
      if (!article || minutes.length < blocks.length) return
      const top = scroller.getBoundingClientRect().top - scroller.scrollTop
      const boxes = blocks.map((block) => block.getBoundingClientRect())
      setMeasured(
        sumBlocks(
          boxes.map((box) => box.top - top),
          boxes.map((box) => box.bottom - top),
          minutes
        )
      )
    }
    const count = (deadline: IdleDeadline): void => {
      while (minutes.length < blocks.length) {
        if (deadline.timeRemaining() < 2) {
          idle = requestIdleCallback(count)
          return
        }
        minutes.push(readingMinutes(blockText(blocks[minutes.length])))
      }
      measure()
    }
    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    const resize = new ResizeObserver(() => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(measure, SETTLE_MS)
    })
    const start = (): void => {
      cancelIdleCallback(idle)
      // The article arrives late when its view is still loading.
      if (articleRef.current !== article) {
        if (article) resize.unobserve(article)
        article = articleRef.current
        if (article) resize.observe(article)
      }
      blocks = article && !isCodeFile(article) ? [...article.children] : []
      minutes = []
      idle = requestIdleCallback(count)
    }
    const mutations = new MutationObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(start, SETTLE_MS)
    })
    mutations.observe(scroller, { childList: true, subtree: true, characterData: true })
    start()
    return () => {
      cancelIdleCallback(idle)
      clearTimeout(timer)
      clearTimeout(resizeTimer)
      resize.disconnect()
      mutations.disconnect()
    }
  }, [articleRef, scroller])

  const locate = useCallback((): Place | null => {
    if (!scroller || !measured || measured.total < LONG_MINUTES) return null
    const part = scrolledPart(scroller)
    if (part === undefined) return null
    const line = readingLine(scroller.scrollTop, scroller.clientHeight, part)
    const read = part === 1 ? measured.total : minutesAbove(measured, line)
    return { part: part === 1 ? 1 : read / measured.total, minutesLeft: measured.total - read }
  }, [scroller, measured])

  return (
    scroller && (
      <ProgressText key={mode} slot={slot} mode={mode} scroller={scroller} locate={locate} />
    )
  )
}
