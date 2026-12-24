import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentSubject } from '../../../shared/agent'
import { boxBetween, pageRegion, type Box } from '../pdf/page-region'

/** Smaller than this, in px, is a click rather than a region. */
const MIN_SIZE = 8

interface Drag {
  page: HTMLElement
  start: [number, number]
  box: Box
}

/**
 * Marks a part of a PDF page to ask about: by dragging with Alt held, or once after
 * `armed` is set. Covers the document meanwhile, so the drag selects no text.
 */
export default function RegionPicker({
  armed,
  onDisarm,
  onPick
}: {
  armed: boolean
  onDisarm: () => void
  onPick: (subject: AgentSubject) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const [alt, setAlt] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const cover = useRef<HTMLDivElement>(null)
  const active = armed || alt || drag !== null

  useEffect(() => {
    // Pointer events tell of Alt too, when the keys go to the tab bar's page. With Ctrl it
    // is AltGr, a typing key.
    const track = (e: KeyboardEvent | globalThis.PointerEvent): void =>
      setAlt(e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey)
    const blur = (): void => {
      setAlt(false)
      setDrag(null)
    }
    window.addEventListener('keydown', track)
    window.addEventListener('keyup', track)
    window.addEventListener('pointermove', track)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', track)
      window.removeEventListener('keyup', track)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('blur', blur)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setDrag(null)
        setAlt(false)
        onDisarm()
      }
    }
    // Released by itself, Alt would move the keys to the window's menu on Windows.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [active, onDisarm])

  if (!active) return null

  const down = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const page = document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest<HTMLElement>('[data-pdf-page]'))
      .find(Boolean)
    if (!page) return onDisarm()
    e.currentTarget.setPointerCapture(e.pointerId)
    const start: [number, number] = [e.clientX, e.clientY]
    setDrag({ page, start, box: boxBetween(start, start, page.getBoundingClientRect()) })
  }
  const move = (e: PointerEvent): void => {
    if (!drag) return
    const box = boxBetween(drag.start, [e.clientX, e.clientY], drag.page.getBoundingClientRect())
    setDrag({ ...drag, box })
  }
  const up = (): void => {
    if (!drag) return
    const { page, box } = drag
    setDrag(null)
    if (box.right - box.left < MIN_SIZE || box.bottom - box.top < MIN_SIZE) return
    const subject = pageRegion(page, box)
    onDisarm()
    if (subject) onPick(subject)
  }
  const origin = cover.current?.getBoundingClientRect()

  return (
    <div
      ref={cover}
      className="absolute inset-0 z-20 cursor-crosshair touch-none overflow-hidden"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      {armed && !drag && (
        <p className="pointer-events-none absolute left-1/2 top-12 -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-ui-caption text-canvas shadow-lg">
          {t('agent.regionHint')}
        </p>
      )}
      {drag && origin && (
        <div
          // The shadow dims everything but the region.
          className="absolute rounded-sm border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
          style={{
            left: drag.box.left - origin.left,
            top: drag.box.top - origin.top,
            width: drag.box.right - drag.box.left,
            height: drag.box.bottom - drag.box.top
          }}
          data-region
        />
      )}
    </div>
  )
}
