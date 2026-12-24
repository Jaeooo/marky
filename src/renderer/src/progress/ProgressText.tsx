import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { ReadingProgress } from '../../../shared/settings'
import { shownMinutes, shownPercent } from './reading-time'

export interface Place {
  /** From 0 to 1. */
  part: number
  minutesLeft: number
}

/**
 * How far the reader is, in the toolbar's slot. Plain text: a screen reader finds it before
 * the title, and is not told of every change.
 */
export default function ProgressText({
  slot,
  mode,
  scroller,
  locate
}: {
  slot: HTMLElement
  mode: Exclude<ReadingProgress, 'off'>
  scroller: HTMLElement
  /** The reader's place; null for a document that shows none. Runs once a frame in a scroll. */
  locate: () => Place | null
}): JSX.Element | null {
  const { t } = useTranslation()
  const [shown, setShown] = useState<number | null>(null)
  const locateRef = useRef(locate)
  locateRef.current = locate

  useEffect(() => {
    let frame = 0
    const update = (): void => {
      frame = 0
      const place = locateRef.current()
      setShown((previous) => {
        if (!place) return null
        if (mode === 'percent') return shownPercent(place.part)
        // The last line is on screen: nothing is left.
        return place.part >= 1 ? null : shownMinutes(place.minutesLeft, previous ?? undefined)
      })
    }
    const schedule = (): void => {
      frame ||= requestAnimationFrame(update)
    }
    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', schedule)
      resize.disconnect()
    }
  }, [scroller, mode, locate])

  if (shown === null) return null
  const hours = Math.floor(shown / 60)
  const minutes = shown % 60
  return createPortal(
    mode === 'percent'
      ? t('viewer.percentRead', { percent: shown })
      : !hours
        ? t('viewer.minutesLeft', { minutes })
        : minutes
          ? t('viewer.hoursMinutesLeft', { hours, minutes })
          : t('viewer.hoursLeft', { hours }),
    slot
  )
}
