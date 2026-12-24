import { useCallback, useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { ReadingProgress } from '../../../shared/settings'
import type { ContinuousLayout } from '../components/PdfContinuous'
import ProgressText, { type Place } from './ProgressText'
import {
  LONG_MINUTES,
  readingLine,
  readingMinutes,
  samplePages,
  scrolledPart
} from './reading-time'

/** The first pages draw before any other is read. */
const START_MS = 1000

/** Without text, as in a scan, only the number of pages tells a long document. */
const LONG_PAGES = 10

/** Minutes for a page, on average over pages from all of the document; null until known. */
function usePageMinutes(doc: PDFDocumentProxy): number | null {
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => {
    let cancelled = false
    let idle = 0
    const timer = setTimeout(async () => {
      const pages = samplePages(doc.numPages)
      let sum = 0
      try {
        for (const number of pages) {
          await new Promise((resolve) => (idle = requestIdleCallback(resolve)))
          if (cancelled) return
          const { items } = await (await doc.getPage(number)).getTextContent()
          if (cancelled) return
          sum += readingMinutes(
            items
              .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
              .join('')
          )
        }
        setMinutes(sum / pages.length)
      } catch {
        // The document was closed, or is damaged: no estimate.
      }
    }, START_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
      cancelIdleCallback(idle)
    }
  }, [doc])
  return minutes
}

/** Progress in a PDF, by pages. */
export default function PdfProgress({
  doc,
  scroller,
  slot,
  mode,
  layout,
  first,
  shown
}: {
  doc: PDFDocumentProxy
  scroller: HTMLElement
  slot: HTMLElement
  mode: Exclude<ReadingProgress, 'off'>
  /** Where the rows are in continuous view; null page by page. */
  layout: ContinuousLayout | null
  /** The first page on screen and how many are beside each other. */
  first: number
  shown: number
}): JSX.Element {
  const pageMinutes = usePageMinutes(doc)
  const locate = useCallback((): Place | null => {
    const pages = doc.numPages
    if (pageMinutes === null) return null
    const long = pageMinutes * pages >= LONG_MINUTES
    if (!long && (mode === 'time' || pageMinutes > 0 || pages < LONG_PAGES)) return null
    const down = scrolledPart(scroller)
    let part: number
    if (layout) {
      part = down ?? 1
      const { tops } = layout
      if (part < 1) {
        const line = readingLine(scroller.scrollTop, scroller.clientHeight, part)
        let low = 0
        let high = tops.length - 1
        while (low < high) {
          const middle = (low + high + 1) >> 1
          if (tops[middle] <= line) low = middle
          else high = middle - 1
        }
        const end = tops[low + 1] ?? scroller.scrollHeight
        part = (low + Math.min(1, Math.max(0, line - tops[low]) / (end - tops[low]))) / tops.length
      }
    } else {
      // A page that is all in view counts once it is turned; the last one ends the document.
      const last = first + shown - 1 >= pages
      part = Math.min(1, (first - 1 + shown * (down ?? (last ? 1 : 0))) / pages)
    }
    return { part, minutesLeft: pageMinutes * pages * (1 - part) }
  }, [doc, scroller, pageMinutes, mode, layout, first, shown])

  return <ProgressText key={mode} slot={slot} mode={mode} scroller={scroller} locate={locate} />
}
